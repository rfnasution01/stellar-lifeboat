#![no_std]

//! Recovery registry that acts as the admin of a Stellar Asset Contract.

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, token, xdr::ToXdr, Address,
    Bytes, BytesN, Env, IntoVal, Val,
};

/// FIPS 204 context string for every backup-key signature.
pub const CONTEXT: &[u8] = b"LIFEBOAT-V1";
/// Message the canary key would have to sign to prove Ed25519 is broken.
pub const CANARY_MESSAGE: &[u8] = b"LIFEBOAT:CANARY:ED25519-IS-BROKEN";

const TTL_THRESHOLD: u32 = 17_280; // ~1 day
const TTL_BUMP: u32 = 2_073_600; // ~120 days

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    NotRegistered = 1,
    AlreadyRegistered = 2,
    NoRequest = 3,
    NotApproved = 4,
    StillWaiting = 5,
    DestinationMismatch = 6,
    AlreadyObjected = 7,
    QDayActive = 8,
    QDayNotActive = 9,
    ContractDestinationRequired = 10,
    NothingToRecover = 11,
    InvalidDestination = 12,
    NoReset = 13,
    RecoveryPending = 14,
    KeyMismatch = 15,
}

#[contracttype]
enum DataKey {
    Asset,
    Issuer,
    CanaryKey,
    Delay,
    QDay,
    Holder(Address),
    Request(Address),
    Reset(Address),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Holder {
    pub backup_key: BytesN<1952>,
    /// Bumped on every request so an old signature cannot be replayed.
    pub nonce: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Request {
    pub destination: Address,
    /// Set by the issuer's approval.
    pub ready_at: Option<u64>,
    pub objected: bool,
}

/// A pending replacement of a lost backup key.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Reset {
    pub new_key: BytesN<1952>,
    /// Set by the issuer's approval.
    pub ready_at: Option<u64>,
    pub objected: bool,
}

#[contractevent]
pub struct ResetRequested {
    #[topic]
    pub holder: Address,
}

#[contractevent]
pub struct ResetApproved {
    #[topic]
    pub holder: Address,
    pub ready_at: u64,
}

#[contractevent]
pub struct ResetStopped {
    #[topic]
    pub holder: Address,
    pub by_issuer: bool,
}

#[contractevent]
pub struct KeyReset {
    #[topic]
    pub holder: Address,
}

#[contractevent]
pub struct Registered {
    #[topic]
    pub holder: Address,
}

#[contractevent]
pub struct RecoveryRequested {
    #[topic]
    pub holder: Address,
    pub destination: Address,
}

#[contractevent]
pub struct RecoveryApproved {
    #[topic]
    pub holder: Address,
    pub ready_at: u64,
}

#[contractevent]
pub struct RecoveryStopped {
    #[topic]
    pub holder: Address,
    pub by_issuer: bool,
}

#[contractevent]
pub struct Recovered {
    #[topic]
    pub holder: Address,
    pub destination: Address,
    pub amount: i128,
}

#[contractevent]
pub struct QDayStarted {
    pub by_canary: bool,
}

#[contract]
pub struct Recovery;

#[contractimpl]
impl Recovery {
    pub fn __constructor(
        env: Env,
        asset: Address,
        issuer: Address,
        canary_key: BytesN<32>,
        delay_seconds: u64,
    ) {
        let store = env.storage().instance();
        store.set(&DataKey::Asset, &asset);
        store.set(&DataKey::Issuer, &issuer);
        store.set(&DataKey::CanaryKey, &canary_key);
        store.set(&DataKey::Delay, &delay_seconds);
        store.set(&DataKey::QDay, &false);
    }

    /// Exact bytes the backup key signs to register.
    pub fn register_message(env: Env, holder: Address, backup_key: BytesN<1952>) -> Bytes {
        let key_hash = env.crypto().sha256(&Bytes::from(backup_key)).to_bytes();
        let mut message = Bytes::from_slice(&env, b"LIFEBOAT:REGISTER:");
        message.append(&env.current_contract_address().to_xdr(&env));
        message.append(&holder.to_xdr(&env));
        message.append(&Bytes::from(key_hash));
        message
    }

    /// Exact bytes the backup key signs to request a recovery.
    pub fn request_message(env: Env, holder: Address, destination: Address) -> Bytes {
        let nonce = load_holder(&env, &holder).map_or(0, |h| h.nonce);
        let mut message = Bytes::from_slice(&env, b"LIFEBOAT:RECOVER:");
        message.append(&env.current_contract_address().to_xdr(&env));
        message.append(&holder.to_xdr(&env));
        message.append(&destination.to_xdr(&env));
        message.extend_from_array(&nonce.to_be_bytes());
        message
    }

    /// Exact bytes the new key signs to ask for a reset.
    pub fn reset_message(env: Env, holder: Address, new_key: BytesN<1952>) -> Bytes {
        let nonce = load_holder(&env, &holder).map_or(0, |h| h.nonce);
        key_message(&env, b"LIFEBOAT:RESET:", &holder, new_key, nonce)
    }

    /// Exact bytes the current key signs to object to the pending reset.
    pub fn keep_message(env: Env, holder: Address) -> Result<Bytes, Error> {
        let record = load_holder(&env, &holder).ok_or(Error::NotRegistered)?;
        let reset = load_reset(&env, &holder).ok_or(Error::NoReset)?;
        Ok(key_message(
            &env,
            b"LIFEBOAT:KEEP:",
            &holder,
            reset.new_key,
            record.nonce,
        ))
    }

    /// Binds a backup key to a holder. Needs the holder's account and proof of the new key.
    /// A registration cannot be replaced, so a stolen account key cannot swap it out.
    pub fn register(
        env: Env,
        holder: Address,
        backup_key: BytesN<1952>,
        proof: BytesN<3309>,
    ) -> Result<(), Error> {
        holder.require_auth();
        if qday(&env) {
            return Err(Error::QDayActive);
        }
        if load_holder(&env, &holder).is_some() {
            return Err(Error::AlreadyRegistered);
        }

        let message = Self::register_message(env.clone(), holder.clone(), backup_key.clone());
        verify_backup(&env, &backup_key, &message, &proof);

        let record = Holder {
            backup_key,
            nonce: 0,
        };
        save(&env, &DataKey::Holder(holder.clone()), &record);
        Registered { holder }.publish(&env);
        Ok(())
    }

    /// Needs only the backup key, because the holder may have lost the account key.
    pub fn request_recovery(
        env: Env,
        holder: Address,
        destination: Address,
        signature: BytesN<3309>,
    ) -> Result<(), Error> {
        let mut record = load_holder(&env, &holder).ok_or(Error::NotRegistered)?;
        if destination == holder {
            return Err(Error::InvalidDestination);
        }
        require_safe_destination(&env, &destination)?;

        let message = Self::request_message(env.clone(), holder.clone(), destination.clone());
        verify_backup(&env, &record.backup_key, &message, &signature);

        record.nonce += 1;
        save(&env, &DataKey::Holder(holder.clone()), &record);
        // Using the current key proves it is not lost, so any pending reset is dropped.
        env.storage()
            .persistent()
            .remove(&DataKey::Reset(holder.clone()));
        let request = Request {
            destination: destination.clone(),
            ready_at: None,
            objected: false,
        };
        save(&env, &DataKey::Request(holder.clone()), &request);
        RecoveryRequested {
            holder,
            destination,
        }
        .publish(&env);
        Ok(())
    }

    /// `destination` must match the request, so it cannot be swapped just before approval.
    pub fn approve(env: Env, holder: Address, destination: Address) -> Result<(), Error> {
        issuer(&env).require_auth();
        let mut request = load_request(&env, &holder).ok_or(Error::NoRequest)?;
        if request.destination != destination {
            return Err(Error::DestinationMismatch);
        }

        let ready_at = env.ledger().timestamp() + delay(&env);
        request.ready_at = Some(ready_at);
        save(&env, &DataKey::Request(holder.clone()), &request);
        RecoveryApproved { holder, ready_at }.publish(&env);
        Ok(())
    }

    /// Lets the holder's own account withdraw an approval, once per request.
    pub fn object(env: Env, holder: Address) -> Result<(), Error> {
        holder.require_auth();
        if qday(&env) {
            return Err(Error::QDayActive);
        }
        let mut request = load_request(&env, &holder).ok_or(Error::NoRequest)?;
        if request.objected {
            return Err(Error::AlreadyObjected);
        }

        request.objected = true;
        request.ready_at = None;
        save(&env, &DataKey::Request(holder.clone()), &request);
        RecoveryStopped {
            holder,
            by_issuer: false,
        }
        .publish(&env);
        Ok(())
    }

    pub fn reject(env: Env, holder: Address) -> Result<(), Error> {
        issuer(&env).require_auth();
        load_request(&env, &holder).ok_or(Error::NoRequest)?;
        env.storage()
            .persistent()
            .remove(&DataKey::Request(holder.clone()));
        RecoveryStopped {
            holder,
            by_issuer: true,
        }
        .publish(&env);
        Ok(())
    }

    /// For a holder who lost the backup file but still has the account.
    /// Needs the account and proof of the new key, then the issuer's approval.
    pub fn request_reset(
        env: Env,
        holder: Address,
        new_key: BytesN<1952>,
        proof: BytesN<3309>,
    ) -> Result<(), Error> {
        holder.require_auth();
        if qday(&env) {
            return Err(Error::QDayActive);
        }
        let mut record = load_holder(&env, &holder).ok_or(Error::NotRegistered)?;
        // Whoever holds only the account key must not interfere with a recovery.
        if load_request(&env, &holder).is_some() {
            return Err(Error::RecoveryPending);
        }

        let message = Self::reset_message(env.clone(), holder.clone(), new_key.clone());
        verify_backup(&env, &new_key, &message, &proof);

        record.nonce += 1;
        save(&env, &DataKey::Holder(holder.clone()), &record);
        let reset = Reset {
            new_key,
            ready_at: None,
            objected: false,
        };
        save(&env, &DataKey::Reset(holder.clone()), &reset);
        ResetRequested { holder }.publish(&env);
        Ok(())
    }

    /// `new_key` must match, so it cannot be swapped just before approval.
    pub fn approve_reset(env: Env, holder: Address, new_key: BytesN<1952>) -> Result<(), Error> {
        issuer(&env).require_auth();
        if qday(&env) {
            return Err(Error::QDayActive);
        }
        let mut reset = load_reset(&env, &holder).ok_or(Error::NoReset)?;
        if reset.new_key != new_key {
            return Err(Error::KeyMismatch);
        }

        let ready_at = env.ledger().timestamp() + delay(&env);
        reset.ready_at = Some(ready_at);
        save(&env, &DataKey::Reset(holder.clone()), &reset);
        ResetApproved { holder, ready_at }.publish(&env);
        Ok(())
    }

    /// Lets the current backup key withdraw an approval, once per reset.
    pub fn object_reset(env: Env, holder: Address, signature: BytesN<3309>) -> Result<(), Error> {
        let record = load_holder(&env, &holder).ok_or(Error::NotRegistered)?;
        let message = Self::keep_message(env.clone(), holder.clone())?;
        verify_backup(&env, &record.backup_key, &message, &signature);

        let mut reset = load_reset(&env, &holder).ok_or(Error::NoReset)?;
        if reset.objected {
            return Err(Error::AlreadyObjected);
        }
        reset.objected = true;
        reset.ready_at = None;
        save(&env, &DataKey::Reset(holder.clone()), &reset);
        ResetStopped {
            holder,
            by_issuer: false,
        }
        .publish(&env);
        Ok(())
    }

    pub fn reject_reset(env: Env, holder: Address) -> Result<(), Error> {
        issuer(&env).require_auth();
        load_reset(&env, &holder).ok_or(Error::NoReset)?;
        env.storage()
            .persistent()
            .remove(&DataKey::Reset(holder.clone()));
        ResetStopped {
            holder,
            by_issuer: true,
        }
        .publish(&env);
        Ok(())
    }

    /// Callable by anyone once the reset is approved and the waiting period is over.
    pub fn execute_reset(env: Env, holder: Address) -> Result<(), Error> {
        if qday(&env) {
            return Err(Error::QDayActive);
        }
        let reset = load_reset(&env, &holder).ok_or(Error::NoReset)?;
        let ready_at = reset.ready_at.ok_or(Error::NotApproved)?;
        if env.ledger().timestamp() < ready_at {
            return Err(Error::StillWaiting);
        }
        let mut record = load_holder(&env, &holder).ok_or(Error::NotRegistered)?;

        record.backup_key = reset.new_key;
        record.nonce += 1;
        save(&env, &DataKey::Holder(holder.clone()), &record);
        env.storage()
            .persistent()
            .remove(&DataKey::Reset(holder.clone()));
        KeyReset { holder }.publish(&env);
        Ok(())
    }

    /// Callable by anyone once the issuer has approved and the waiting period is over.
    pub fn execute(env: Env, holder: Address) -> Result<i128, Error> {
        let request = load_request(&env, &holder).ok_or(Error::NoRequest)?;
        let ready_at = request.ready_at.ok_or(Error::NotApproved)?;
        if env.ledger().timestamp() < ready_at {
            return Err(Error::StillWaiting);
        }
        require_safe_destination(&env, &request.destination)?;

        let asset = asset(&env);
        let amount = token::Client::new(&env, &asset).balance(&holder);
        if amount <= 0 {
            return Err(Error::NothingToRecover);
        }

        // Clear state before calling out to the asset contract.
        env.storage()
            .persistent()
            .remove(&DataKey::Request(holder.clone()));
        env.storage()
            .persistent()
            .remove(&DataKey::Holder(holder.clone()));

        let admin = token::StellarAssetClient::new(&env, &asset);
        admin.clawback(&holder, &amount);
        admin.mint(&request.destination, &amount);

        Recovered {
            holder,
            destination: request.destination,
            amount,
        }
        .publish(&env);
        Ok(amount)
    }

    pub fn declare_qday(env: Env) {
        issuer(&env).require_auth();
        start_qday(&env, false);
    }

    /// Anyone who can sign as the canary has broken Ed25519. Traps on a bad signature.
    pub fn report_canary(env: Env, signature: BytesN<64>) {
        let canary: BytesN<32> = env.storage().instance().get(&DataKey::CanaryKey).unwrap();
        env.crypto().ed25519_verify(
            &canary,
            &Bytes::from_slice(&env, CANARY_MESSAGE),
            &signature,
        );
        start_qday(&env, true);
    }

    /// In Q-Day mode anyone may freeze a registered holder, so a forged Ed25519
    /// signature cannot move the balance before recovery.
    pub fn freeze(env: Env, holder: Address) -> Result<(), Error> {
        if !qday(&env) {
            return Err(Error::QDayNotActive);
        }
        load_holder(&env, &holder).ok_or(Error::NotRegistered)?;
        token::StellarAssetClient::new(&env, &asset(&env)).set_authorized(&holder, &false);
        Ok(())
    }

    /// Issuance keeps working while this contract is the asset admin.
    pub fn mint(env: Env, to: Address, amount: i128) {
        issuer(&env).require_auth();
        token::StellarAssetClient::new(&env, &asset(&env)).mint(&to, &amount);
    }

    /// Hands the asset admin role to another address, so the issuer is never locked in.
    pub fn transfer_admin(env: Env, new_admin: Address) {
        issuer(&env).require_auth();
        token::StellarAssetClient::new(&env, &asset(&env)).set_admin(&new_admin);
    }

    pub fn is_qday(env: Env) -> bool {
        qday(&env)
    }

    pub fn holder(env: Env, holder: Address) -> Option<Holder> {
        load_holder(&env, &holder)
    }

    pub fn request(env: Env, holder: Address) -> Option<Request> {
        load_request(&env, &holder)
    }

    pub fn pending_reset(env: Env, holder: Address) -> Option<Reset> {
        load_reset(&env, &holder)
    }
}

/// `tag || contract || holder || SHA-256(key) || nonce`
fn key_message(
    env: &Env,
    tag: &[u8],
    holder: &Address,
    key: BytesN<1952>,
    nonce: u64,
) -> Bytes {
    let key_hash = env.crypto().sha256(&Bytes::from(key)).to_bytes();
    let mut message = Bytes::from_slice(env, tag);
    message.append(&env.current_contract_address().to_xdr(env));
    message.append(&holder.clone().to_xdr(env));
    message.append(&Bytes::from(key_hash));
    message.extend_from_array(&nonce.to_be_bytes());
    message
}

fn load_reset(env: &Env, holder: &Address) -> Option<Reset> {
    env.storage()
        .persistent()
        .get(&DataKey::Reset(holder.clone()))
}

fn asset(env: &Env) -> Address {
    env.storage().instance().get(&DataKey::Asset).unwrap()
}

fn issuer(env: &Env) -> Address {
    env.storage().instance().extend_ttl(TTL_THRESHOLD, TTL_BUMP);
    env.storage().instance().get(&DataKey::Issuer).unwrap()
}

fn delay(env: &Env) -> u64 {
    env.storage().instance().get(&DataKey::Delay).unwrap()
}

fn qday(env: &Env) -> bool {
    env.storage().instance().get(&DataKey::QDay).unwrap_or(false)
}

fn start_qday(env: &Env, by_canary: bool) {
    env.storage().instance().set(&DataKey::QDay, &true);
    env.storage().instance().extend_ttl(TTL_THRESHOLD, TTL_BUMP);
    QDayStarted { by_canary }.publish(env);
}

fn load_holder(env: &Env, holder: &Address) -> Option<Holder> {
    env.storage()
        .persistent()
        .get(&DataKey::Holder(holder.clone()))
}

fn load_request(env: &Env, holder: &Address) -> Option<Request> {
    env.storage()
        .persistent()
        .get(&DataKey::Request(holder.clone()))
}

fn save<V: IntoVal<Env, Val>>(env: &Env, key: &DataKey, value: &V) {
    env.storage().persistent().set(key, value);
    env.storage()
        .persistent()
        .extend_ttl(key, TTL_THRESHOLD, TTL_BUMP);
    env.storage().instance().extend_ttl(TTL_THRESHOLD, TTL_BUMP);
}

fn verify_backup(env: &Env, key: &BytesN<1952>, message: &Bytes, signature: &BytesN<3309>) {
    // Traps if the signature is invalid.
    env.crypto().ml_dsa_65_verify(
        key,
        message,
        signature,
        &Bytes::from_slice(env, CONTEXT),
    );
}

/// `G…` accounts are secured by Ed25519, so they are not safe destinations after Q-Day.
fn require_safe_destination(env: &Env, destination: &Address) -> Result<(), Error> {
    if qday(env) {
        // Account and contract strkeys are both 56 characters.
        let mut strkey = [0u8; 56];
        destination.to_string().copy_into_slice(&mut strkey);
        if strkey[0] != b'C' {
            return Err(Error::ContractDestinationRequired);
        }
    }
    Ok(())
}

#[cfg(test)]
mod test;
