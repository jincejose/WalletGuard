"""Read-only registry verification and wallet-signed Sepolia transaction preparation."""

import json
from datetime import UTC, datetime
from pathlib import Path
from urllib.parse import urlparse
from urllib.request import Request, build_opener

from flask import current_app
from flask.views import MethodView
from flask_jwt_extended import get_jwt_identity, jwt_required
from flask_smorest import Blueprint, abort
from marshmallow import Schema, fields, validate

from .chains import NoRedirect, ProviderError, rpc_batch, uint, verified_rpc
from .schemas import ObjectSchema

registry = Blueprint(
    "registry",
    __name__,
    url_prefix="/api/v1/registry",
    description="Custom WalletGuardRegistry deployment and caller-owned spender policies",
)
ADDRESS = r"^0x[a-fA-F0-9]{40}$"
TX_HASH = r"^0x[a-fA-F0-9]{64}$"
ZERO = "0x" + "0" * 40


def artifact():
    path = Path(__file__).resolve().parents[1] / "contract_artifacts" / "WalletGuardRegistry.json"
    return json.loads(path.read_text(encoding="utf-8"))


def configured_registry(user_id):
    personal = current_app.extensions["mongo_db"].registry_deployments.find_one(
        {"user_id": user_id, "chain_id": 11155111}, {"_id": 0}, sort=[("confirmed_at", -1)]
    )
    if personal:
        return personal
    address = current_app.config.get("WALLETGUARD_REGISTRY_ADDRESS", "")
    if address:
        return {"address": address.lower(), "chain_id": 11155111, "source": "server configuration"}
    return None


def verify_code(url, address):
    code = rpc_batch(url, [("eth_getCode", [address, "latest"])])[0]
    if not isinstance(code, str) or code.lower() != artifact()["deployedBytecode"].lower():
        raise ProviderError("Registry address does not contain the expected WalletGuard bytecode.")


def local_rpc(method, params):
    url = current_app.config.get("LOCAL_EVM_RPC_URL", "")
    parsed = urlparse(url)
    if (
        parsed.scheme != "http"
        or parsed.hostname not in ("walletguard-chain", "127.0.0.1", "localhost")
        or parsed.port != 8545
    ):
        raise ProviderError("Local registry node is not configured.")
    if method not in ("eth_chainId", "eth_getCode", "eth_getTransactionReceipt"):
        raise ProviderError("Local registry API is read-only.")
    req = Request(
        url,
        data=json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}).encode(),
        headers={"Content-Type": "application/json"},
    )
    try:
        with build_opener(NoRedirect).open(req, timeout=3) as response:
            data = json.loads(response.read(1_000_000))
        if data.get("id") != 1 or "error" in data or "result" not in data:
            raise ProviderError("Local registry RPC rejected the read.")
        return data["result"]
    except (OSError, ValueError, TypeError) as exc:
        raise ProviderError("Local registry node is unavailable.") from exc


def local_info():
    path = current_app.config.get("LOCAL_REGISTRY_DEPLOYMENT_PATH", "")
    if not path or not Path(path).is_file():
        return {
            "status": "not_deployed",
            "chain_id": 31337,
            "network": "Local development blockchain",
        }
    try:
        deployment = json.loads(Path(path).read_text(encoding="utf-8"))
        code = local_rpc("eth_getCode", [deployment["address"], "latest"])
        if (
            uint(local_rpc("eth_chainId", [])) != 31337
            or code.lower() != artifact()["deployedBytecode"].lower()
        ):
            raise ProviderError("Local deployment does not match the compiled contract.")
        receipt = local_rpc("eth_getTransactionReceipt", [deployment["transaction_hash"]])
        if (
            not receipt
            or uint(receipt["status"]) != 1
            or receipt.get("contractAddress", "").lower() != deployment["address"].lower()
        ):
            raise ProviderError("Local deployment receipt could not be verified.")
        return {
            **deployment,
            "status": "verified",
            "verification": "Receipt and runtime bytecode verified; local chain only.",
        }
    except (ProviderError, OSError, ValueError, KeyError, AttributeError, TypeError) as exc:
        return {
            "status": "unavailable",
            "chain_id": 31337,
            "detail": str(exc)
            if isinstance(exc, ProviderError)
            else "Invalid local deployment manifest.",
        }


def registry_policy(user_id, owner, spender):
    deployment = configured_registry(user_id)
    if not deployment:
        return {"status": "not_deployed", "blocked": None}
    url = verified_rpc(11155111)
    verify_code(url, deployment["address"])
    data = (
        artifact()["selectors"]["isSpenderBlocked"]
        + owner[2:].lower().zfill(64)
        + spender[2:].lower().zfill(64)
    )
    raw = rpc_batch(url, [("eth_call", [{"to": deployment["address"], "data": data}, "latest"])])[0]
    value = uint(raw)
    if value not in (0, 1) or len(raw) != 66:
        raise ProviderError("Registry returned an invalid preference.")
    return {
        "status": "verified",
        "address": deployment["address"],
        "chain_id": 11155111,
        "owner": owner.lower(),
        "spender": spender.lower(),
        "blocked": bool(value),
    }


class OwnerSchema(Schema):
    owner = fields.String(required=True, validate=validate.Regexp(ADDRESS))


class PolicyQuery(OwnerSchema):
    spender = fields.String(required=True, validate=validate.Regexp(ADDRESS))


class PolicyInput(PolicyQuery):
    blocked = fields.Boolean(required=True)


class DeploymentInput(OwnerSchema):
    transaction_hash = fields.String(required=True, validate=validate.Regexp(TX_HASH))


def provider_failure(operation):
    try:
        return operation()
    except ProviderError as exc:
        abort(503, message=str(exc))


@registry.route("")
class RegistryInfo(MethodView):
    @jwt_required()
    @registry.response(200, ObjectSchema)
    def get(self):
        deployment = configured_registry(get_jwt_identity())
        sepolia = {"status": "not_deployed", "chain_id": 11155111}
        if deployment:
            try:
                verify_code(verified_rpc(11155111), deployment["address"])
                sepolia = {**deployment, "status": "verified"}
            except ProviderError as exc:
                sepolia = {**deployment, "status": "unavailable", "detail": str(exc)}
        return {
            "data": {
                "contract_name": "WalletGuardRegistry",
                "compiler_version": artifact()["compilerVersion"],
                "local": local_info(),
                "sepolia": sepolia,
                "purpose": (
                    "Wallet-owned spender preferences. Does not hold funds or "
                    "revoke ERC-20 allowances."
                ),
            }
        }


@registry.route("/deployment-transaction")
class DeploymentTransaction(MethodView):
    @jwt_required()
    @registry.arguments(OwnerSchema)
    @registry.response(200, ObjectSchema)
    def post(self, data):
        return {
            "data": {
                "from": data["owner"].lower(),
                "chainId": "0xaa36a7",
                "value": "0x0",
                "data": artifact()["bytecode"],
            }
        }


@registry.route("/deployments")
class ConfirmDeployment(MethodView):
    @jwt_required()
    @registry.arguments(DeploymentInput)
    @registry.response(200, ObjectSchema)
    def post(self, data):
        def confirm():
            url = verified_rpc(11155111)
            receipt, transaction = rpc_batch(
                url,
                [
                    ("eth_getTransactionReceipt", [data["transaction_hash"]]),
                    ("eth_getTransactionByHash", [data["transaction_hash"]]),
                ],
            )
            if not receipt:
                return {"data": {"state": "pending"}}
            if uint(receipt["status"]) != 1:
                return {"data": {"state": "reverted"}}
            address = receipt.get("contractAddress")
            if (
                not address
                or not transaction
                or transaction.get("to") is not None
                or transaction.get("from", "").lower() != data["owner"].lower()
                or transaction.get("input", "").lower() != artifact()["bytecode"].lower()
            ):
                abort(
                    422, message="Transaction is not this wallet's WalletGuardRegistry deployment."
                )
            verify_code(url, address)
            deployment = {
                "user_id": get_jwt_identity(),
                "chain_id": 11155111,
                "address": address.lower(),
                "transaction_hash": data["transaction_hash"].lower(),
                "deployer": data["owner"].lower(),
                "block_number": uint(receipt["blockNumber"]),
                "confirmed_at": datetime.now(UTC).isoformat(),
            }
            current_app.extensions["mongo_db"].registry_deployments.update_one(
                {
                    "user_id": get_jwt_identity(),
                    "transaction_hash": data["transaction_hash"].lower(),
                },
                {"$set": deployment},
                upsert=True,
            )
            return {"data": {"state": "confirmed", **deployment}}

        return provider_failure(confirm)


@registry.route("/spender")
class ReadPreference(MethodView):
    @jwt_required()
    @registry.arguments(PolicyQuery, location="query")
    @registry.response(200, ObjectSchema)
    def get(self, data):
        return provider_failure(
            lambda: {"data": registry_policy(get_jwt_identity(), data["owner"], data["spender"])}
        )


@registry.route("/preference-transaction")
class PreferenceTransaction(MethodView):
    @jwt_required()
    @registry.arguments(PolicyInput)
    @registry.response(200, ObjectSchema)
    def post(self, data):
        if data["spender"].lower() == ZERO:
            abort(422, message="Spender cannot be the zero address.")

        def prepare():
            deployment = configured_registry(get_jwt_identity())
            if not deployment:
                abort(409, message="Deploy or configure a Sepolia registry first.")
            verify_code(verified_rpc(11155111), deployment["address"])
            call = (
                artifact()["selectors"]["setSpenderBlocked"]
                + data["spender"][2:].lower().zfill(64)
                + ("1" if data["blocked"] else "0").zfill(64)
            )
            return {
                "data": {
                    "from": data["owner"].lower(),
                    "to": deployment["address"],
                    "chainId": "0xaa36a7",
                    "value": "0x0",
                    "data": call,
                }
            }

        return provider_failure(prepare)


@registry.route("/receipts/<string:transaction_hash>")
class RegistryReceipt(MethodView):
    @jwt_required()
    @registry.response(200, ObjectSchema)
    def get(self, transaction_hash):
        if len(transaction_hash) != 66 or not transaction_hash.startswith("0x"):
            abort(422, message="Invalid transaction hash.")
        try:
            int(transaction_hash[2:], 16)
        except ValueError:
            abort(422, message="Invalid transaction hash.")

        def load():
            receipt = rpc_batch(
                verified_rpc(11155111), [("eth_getTransactionReceipt", [transaction_hash])]
            )[0]
            return {
                "data": {
                    "state": "pending"
                    if receipt is None
                    else "confirmed"
                    if uint(receipt["status"]) == 1
                    else "reverted"
                }
            }

        return provider_failure(load)
