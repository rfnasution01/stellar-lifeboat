#![no_std]

//! Minimal smart account controlled by a single ML-DSA-65 key.

use soroban_sdk::{
    auth::{Context, CustomAccountInterface},
    contract, contracterror, contractimpl, contracttype,
    crypto::Hash,
    Bytes, BytesN, Env, Vec,
};

pub const CONTEXT: &[u8] = b"LIFEBOAT-ACCOUNT-V1";

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum AccountError {
    NotInitialized = 1,
}

#[contracttype]
enum DataKey {
    PublicKey,
}

#[contract]
pub struct PqAccount;

#[contractimpl]
impl PqAccount {
    pub fn __constructor(env: Env, public_key: BytesN<1952>) {
        env.storage().instance().set(&DataKey::PublicKey, &public_key);
    }
}

#[contractimpl]
impl CustomAccountInterface for PqAccount {
    type Signature = BytesN<3309>;
    type Error = AccountError;

    #[allow(non_snake_case)]
    fn __check_auth(
        env: Env,
        signature_payload: Hash<32>,
        signature: BytesN<3309>,
        _auth_contexts: Vec<Context>,
    ) -> Result<(), AccountError> {
        let public_key: BytesN<1952> = env
            .storage()
            .instance()
            .get(&DataKey::PublicKey)
            .ok_or(AccountError::NotInitialized)?;

        // Traps if the signature is invalid.
        env.crypto().ml_dsa_65_verify(
            &public_key,
            &Bytes::from(signature_payload.to_bytes()),
            &signature,
            &Bytes::from_slice(&env, CONTEXT),
        );
        Ok(())
    }
}

#[cfg(test)]
mod test;
