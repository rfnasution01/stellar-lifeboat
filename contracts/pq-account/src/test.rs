extern crate std;

use ml_dsa::{ExpandedSigningKey, MlDsa65};
use soroban_sdk::{vec, BytesN, Env, IntoVal};

use crate::{AccountError, PqAccount, CONTEXT};

fn key(seed: u8) -> ExpandedSigningKey<MlDsa65> {
    ExpandedSigningKey::<MlDsa65>::from_seed(&[seed; 32].into())
}

fn sign(env: &Env, key: &ExpandedSigningKey<MlDsa65>, message: &[u8]) -> BytesN<3309> {
    let signature = key.sign_deterministic(message, CONTEXT).unwrap();
    BytesN::from_array(env, signature.encode().as_slice().try_into().unwrap())
}

#[test]
fn accepts_its_own_key_and_rejects_others() {
    let env = Env::default();
    let owner = key(1);
    let public_key: BytesN<1952> = BytesN::from_array(
        &env,
        owner.verifying_key().encode().as_slice().try_into().unwrap(),
    );
    let account = env.register(PqAccount, (public_key,));
    let payload = [7u8; 32];

    let check = |signature: BytesN<3309>| {
        env.try_invoke_contract_check_auth::<AccountError>(
            &account,
            &BytesN::from_array(&env, &payload),
            signature.into_val(&env),
            &vec![&env],
        )
    };

    assert!(check(sign(&env, &owner, &payload)).is_ok());
    assert!(check(sign(&env, &key(2), &payload)).is_err());
}
