"""FormSurface's keys through the family's shared store (app/form_secrets.py, CONTRACTS.md C5).

start() runs once when the engine starts, before any key is read. FormSurface kept no keys before 0.72.0, so there is
nothing to migrate. On Android the app hands start() the data key it unwrapped with the Android Keystore.
"""

from app import form_secrets, key_index
from app.agent import config

APP_ID = "formsurface"
SecretsError = form_secrets.SecretsError
_started = {"done": False}


def start(android_key=None) -> None:
    form_secrets.configure(APP_ID, config.data_dir(), android_key=android_key)
    _started["done"] = True


def started() -> bool:
    return _started["done"]


def _ready() -> None:
    if _started["done"]:
        return
    if config.android():
        raise SecretsError("the engine was started without its Android data key, so keys cannot be opened")
    start()


def get(name: str) -> str | None:
    _ready()
    return key_index.get(name) or None


def put(name: str, value: str) -> None:
    _ready()
    key_index.put(name, value)


def delete(name: str) -> None:
    _ready()
    key_index.delete(name)


def summary(name: str) -> tuple[bool, str]:
    _ready()
    return key_index.summary(name)


def adopt() -> None:
    _ready()
    try:
        key_index.adopt()
    except (SecretsError, OSError):
        return


def where() -> dict:
    _ready()
    found = {"store": key_index.store()}
    if found["store"] == "system":
        return {**found, "message": "Keys are kept in this computer's password store."}
    if config.android():
        return {**found, "message": "Keys are kept in an encrypted file in FormSurface's own storage, its key held by the Android Keystore."}
    return {**found, "message": "No system password store answers here, so keys are kept in an encrypted file in the FormSurface data folder, readable only by your account, with its key in your config folder."}
