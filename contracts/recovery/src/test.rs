extern crate std;

use ed25519_dalek::{Signer, SigningKey};
use ml_dsa::{ExpandedSigningKey, MlDsa65};
use soroban_sdk::{
    testutils::{Address as _, IssuerFlags, Ledger as _},
    token, Address, Bytes, BytesN, Env, String,
};

use crate::{Error, Recovery, RecoveryClient, CANARY_MESSAGE, CONTEXT};

const DELAY: u64 = 3_600;
const BALANCE: i128 = 1_000;

struct Setup {
    env: Env,
    client: RecoveryClient<'static>,
    token: token::Client<'static>,
    holder: Address,
    backup: ExpandedSigningKey<MlDsa65>,
    canary: SigningKey,
}

fn pq_key(seed: u8) -> ExpandedSigningKey<MlDsa65> {
    ExpandedSigningKey::<MlDsa65>::from_seed(&[seed; 32].into())
}

fn public_key(env: &Env, key: &ExpandedSigningKey<MlDsa65>) -> BytesN<1952> {
    BytesN::from_array(
        env,
        key.verifying_key().encode().as_slice().try_into().unwrap(),
    )
}

fn sign(env: &Env, key: &ExpandedSigningKey<MlDsa65>, message: &Bytes) -> BytesN<3309> {
    let mut raw = std::vec![0u8; message.len() as usize];
    message.copy_into_slice(&mut raw);
    let signature = key.sign_deterministic(&raw, CONTEXT).unwrap();
    BytesN::from_array(env, signature.encode().as_slice().try_into().unwrap())
}

/// A clawback-enabled asset whose admin is the recovery contract, and one funded holder.
/// Account authorizations are mocked; ML-DSA and canary signatures are really verified.
fn setup() -> Setup {
    let env = Env::default();
    env.mock_all_auths();

    let sac = env.register_stellar_asset_contract_v2(Address::generate(&env));
    sac.issuer().set_flag(IssuerFlags::RevocableFlag);
    sac.issuer().set_flag(IssuerFlags::ClawbackEnabledFlag);
    let asset = sac.address();

    let canary = SigningKey::from_bytes(&[9u8; 32]);
    let canary_key = BytesN::from_array(&env, &canary.verifying_key().to_bytes());
    let id = env.register(
        Recovery,
        (
            asset.clone(),
            Address::generate(&env),
            canary_key,
            DELAY,
        ),
    );
    token::StellarAssetClient::new(&env, &asset).set_admin(&id);

    let client = RecoveryClient::new(&env, &id);
    let holder = Address::generate(&env);
    client.mint(&holder, &BALANCE);

    Setup {
        token: token::Client::new(&env, &asset),
        client,
        holder,
        backup: pq_key(1),
        canary,
        env,
    }
}

impl Setup {
    fn register(&self) {
        let key = public_key(&self.env, &self.backup);
        let message = self.client.register_message(&self.holder, &key);
        let proof = sign(&self.env, &self.backup, &message);
        self.client.register(&self.holder, &key, &proof);
    }

    fn request_signature(&self, destination: &Address) -> BytesN<3309> {
        let message = self.client.request_message(&self.holder, destination);
        sign(&self.env, &self.backup, &message)
    }

    fn request(&self, destination: &Address) {
        let signature = self.request_signature(destination);
        self.client
            .request_recovery(&self.holder, destination, &signature);
    }

    fn wait(&self) {
        self.env.ledger().with_mut(|l| l.timestamp += DELAY);
    }
}

#[test]
fn recovers_the_balance_after_approval_and_delay() {
    let s = setup();
    s.register();
    let destination = Address::generate(&s.env);
    s.request(&destination);
    s.client.approve(&s.holder, &destination);

    assert_eq!(
        s.client.try_execute(&s.holder),
        Err(Ok(Error::StillWaiting))
    );
    s.wait();

    assert_eq!(s.client.execute(&s.holder), BALANCE);
    assert_eq!(s.token.balance(&s.holder), 0);
    assert_eq!(s.token.balance(&destination), BALANCE);
    assert_eq!(s.client.holder(&s.holder), None);
}

#[test]
fn execute_needs_issuer_approval() {
    let s = setup();
    s.register();
    s.request(&Address::generate(&s.env));
    s.wait();

    assert_eq!(s.client.try_execute(&s.holder), Err(Ok(Error::NotApproved)));
}

#[test]
fn registration_cannot_be_replaced() {
    let s = setup();
    s.register();
    let thief = pq_key(2);
    let key = public_key(&s.env, &thief);
    let proof = sign(&s.env, &thief, &s.client.register_message(&s.holder, &key));

    assert_eq!(
        s.client.try_register(&s.holder, &key, &proof),
        Err(Ok(Error::AlreadyRegistered))
    );
}

#[test]
fn rejects_wrong_key_swapped_destination_and_replay() {
    let s = setup();
    s.register();
    let destination = Address::generate(&s.env);
    let other = Address::generate(&s.env);

    let message = s.client.request_message(&s.holder, &destination);
    let forged = sign(&s.env, &pq_key(2), &message);
    assert!(s
        .client
        .try_request_recovery(&s.holder, &destination, &forged)
        .is_err());

    // A valid signature for one destination does not work for another.
    let signature = s.request_signature(&destination);
    assert!(s
        .client
        .try_request_recovery(&s.holder, &other, &signature)
        .is_err());

    s.client
        .request_recovery(&s.holder, &destination, &signature);
    s.client.reject(&s.holder);
    assert!(s
        .client
        .try_request_recovery(&s.holder, &destination, &signature)
        .is_err());
}

#[test]
fn approval_must_name_the_requested_destination() {
    let s = setup();
    s.register();
    s.request(&Address::generate(&s.env));

    assert_eq!(
        s.client
            .try_approve(&s.holder, &Address::generate(&s.env)),
        Err(Ok(Error::DestinationMismatch))
    );
}

#[test]
fn holder_can_object_only_once() {
    let s = setup();
    s.register();
    let destination = Address::generate(&s.env);
    s.request(&destination);
    s.client.approve(&s.holder, &destination);

    s.client.object(&s.holder);
    s.wait();
    assert_eq!(s.client.try_execute(&s.holder), Err(Ok(Error::NotApproved)));

    s.client.approve(&s.holder, &destination);
    assert_eq!(
        s.client.try_object(&s.holder),
        Err(Ok(Error::AlreadyObjected))
    );
}

#[test]
fn canary_signature_starts_qday() {
    let s = setup();
    s.register();
    assert_eq!(
        s.client.try_freeze(&s.holder),
        Err(Ok(Error::QDayNotActive))
    );

    let wrong = SigningKey::from_bytes(&[8u8; 32]).sign(CANARY_MESSAGE);
    let wrong = BytesN::from_array(&s.env, &wrong.to_bytes());
    assert!(s.client.try_report_canary(&wrong).is_err());
    assert!(!s.client.is_qday());

    let signature = s.canary.sign(CANARY_MESSAGE);
    s.client
        .report_canary(&BytesN::from_array(&s.env, &signature.to_bytes()));
    assert!(s.client.is_qday());

    s.client.freeze(&s.holder);
    assert!(s
        .token
        .try_transfer(&s.holder, &Address::generate(&s.env), &1)
        .is_err());

    // A frozen balance can still be recovered to a contract account.
    let destination = Address::generate(&s.env);
    s.request(&destination);
    s.client.approve(&s.holder, &destination);
    s.wait();
    assert_eq!(s.client.execute(&s.holder), BALANCE);
}

#[test]
fn qday_refuses_ed25519_destinations_and_new_registrations() {
    let s = setup();
    s.register();
    s.client.declare_qday();

    let account = Address::from_string(&String::from_str(
        &s.env,
        "GBMHVZEY3UBBBX656S2FSA55P4GVVNXMMWJRMVKHGVT6VJZCW3YPH5FW",
    ));
    let signature = s.request_signature(&account);
    assert_eq!(
        s.client
            .try_request_recovery(&s.holder, &account, &signature),
        Err(Ok(Error::ContractDestinationRequired))
    );

    let newcomer = Address::generate(&s.env);
    let key = public_key(&s.env, &s.backup);
    let proof = sign(
        &s.env,
        &s.backup,
        &s.client.register_message(&newcomer, &key),
    );
    assert_eq!(
        s.client.try_register(&newcomer, &key, &proof),
        Err(Ok(Error::QDayActive))
    );
}

impl Setup {
    /// Asks to replace the backup key with the one derived from `seed`.
    fn request_reset(&self, seed: u8) -> (ExpandedSigningKey<MlDsa65>, BytesN<1952>) {
        let new = pq_key(seed);
        let key = public_key(&self.env, &new);
        let message = self.client.reset_message(&self.holder, &key);
        let proof = sign(&self.env, &new, &message);
        self.client.request_reset(&self.holder, &key, &proof);
        (new, key)
    }

    fn object_reset(&self) {
        let message = self.client.keep_message(&self.holder);
        let signature = sign(&self.env, &self.backup, &message);
        self.client.object_reset(&self.holder, &signature);
    }
}

#[test]
fn reset_replaces_a_lost_key_after_approval_and_delay() {
    let mut s = setup();
    s.register();
    let (new, key) = s.request_reset(5);
    assert_eq!(
        s.client.try_execute_reset(&s.holder),
        Err(Ok(Error::NotApproved))
    );

    s.client.approve_reset(&s.holder, &key);
    assert_eq!(
        s.client.try_execute_reset(&s.holder),
        Err(Ok(Error::StillWaiting))
    );
    s.wait();
    s.client.execute_reset(&s.holder);
    assert_eq!(s.client.holder(&s.holder).unwrap().backup_key, key);

    // The old key no longer recovers anything, the new one does.
    let destination = Address::generate(&s.env);
    let old_signature = s.request_signature(&destination);
    assert!(s
        .client
        .try_request_recovery(&s.holder, &destination, &old_signature)
        .is_err());
    s.backup = new;
    s.request(&destination);
    s.client.approve(&s.holder, &destination);
    s.wait();
    assert_eq!(s.client.execute(&s.holder), BALANCE);
}

#[test]
fn reset_needs_a_registration_and_the_named_key() {
    let s = setup();
    let new = pq_key(5);
    let key = public_key(&s.env, &new);
    let proof = sign(&s.env, &new, &s.client.reset_message(&s.holder, &key));
    assert_eq!(
        s.client.try_request_reset(&s.holder, &key, &proof),
        Err(Ok(Error::NotRegistered))
    );

    s.register();
    s.request_reset(5);
    let other = public_key(&s.env, &pq_key(6));
    assert_eq!(
        s.client.try_approve_reset(&s.holder, &other),
        Err(Ok(Error::KeyMismatch))
    );
}

#[test]
fn current_key_can_object_to_a_reset_only_once() {
    let s = setup();
    s.register();
    let (_, key) = s.request_reset(5);
    s.client.approve_reset(&s.holder, &key);

    // A key other than the current one cannot object.
    let forged = sign(&s.env, &pq_key(5), &s.client.keep_message(&s.holder));
    assert!(s.client.try_object_reset(&s.holder, &forged).is_err());

    s.object_reset();
    s.wait();
    assert_eq!(
        s.client.try_execute_reset(&s.holder),
        Err(Ok(Error::NotApproved))
    );

    // The issuer has the last word.
    s.client.approve_reset(&s.holder, &key);
    let signature = sign(&s.env, &s.backup, &s.client.keep_message(&s.holder));
    assert_eq!(
        s.client.try_object_reset(&s.holder, &signature),
        Err(Ok(Error::AlreadyObjected))
    );
}

#[test]
fn recovery_takes_priority_over_reset() {
    let s = setup();
    s.register();
    let (_, key) = s.request_reset(5);
    s.client.approve_reset(&s.holder, &key);

    s.request(&Address::generate(&s.env));
    assert_eq!(s.client.pending_reset(&s.holder), None);

    let new = pq_key(6);
    let key = public_key(&s.env, &new);
    let proof = sign(&s.env, &new, &s.client.reset_message(&s.holder, &key));
    assert_eq!(
        s.client.try_request_reset(&s.holder, &key, &proof),
        Err(Ok(Error::RecoveryPending))
    );
}

#[test]
fn issuer_can_reject_a_reset_and_the_request_cannot_be_replayed() {
    let s = setup();
    s.register();
    let new = pq_key(5);
    let key = public_key(&s.env, &new);
    let proof = sign(&s.env, &new, &s.client.reset_message(&s.holder, &key));
    s.client.request_reset(&s.holder, &key, &proof);
    s.client.reject_reset(&s.holder);

    assert_eq!(s.client.pending_reset(&s.holder), None);
    assert!(s
        .client
        .try_request_reset(&s.holder, &key, &proof)
        .is_err());
}

#[test]
fn qday_closes_resets_including_approved_ones() {
    let s = setup();
    s.register();
    let (_, key) = s.request_reset(5);
    s.client.approve_reset(&s.holder, &key);
    s.client.declare_qday();
    s.wait();

    assert_eq!(
        s.client.try_execute_reset(&s.holder),
        Err(Ok(Error::QDayActive))
    );
    assert_eq!(
        s.client.try_approve_reset(&s.holder, &key),
        Err(Ok(Error::QDayActive))
    );
}
