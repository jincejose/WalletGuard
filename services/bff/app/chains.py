"""Server-owned EVM providers. No client-supplied URLs or signing material."""

import hashlib
import json
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from decimal import Decimal, InvalidOperation, localcontext
from urllib.error import URLError
from urllib.parse import urlparse
from urllib.request import HTTPRedirectHandler, Request, build_opener

from flask import current_app

from .cache import cached

CHAINS = {
    1: {
        "name": "Ethereum",
        "symbol": "ETH",
        "price_id": "ethereum",
        "explorer": "https://etherscan.io",
        "rpc_key": "ETHEREUM_RPC_URL",
    },
    137: {
        "name": "Polygon",
        "symbol": "POL",
        "price_id": "polygon-ecosystem-token",
        "explorer": "https://polygonscan.com",
        "rpc_key": "POLYGON_RPC_URL",
    },
    11155111: {
        "name": "Sepolia",
        "symbol": "ETH",
        "price_id": None,
        "explorer": "https://sepolia.etherscan.io",
        "rpc_key": "SEPOLIA_RPC_URL",
    },
}

TOKENS = [
    {
        "chain_id": 1,
        "address": "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48",
        "symbol": "USDC",
        "decimals": 6,
        "price_id": "usd-coin",
    },
    {
        "chain_id": 137,
        "address": "0x3c499c542cef5e3811e1192ce70d8cc03d5c3359",
        "symbol": "USDC",
        "decimals": 6,
        "price_id": "usd-coin",
    },
    {
        "chain_id": 11155111,
        "address": "0x1c7d4b196cb0c7b01d743fbc6116a902379c7238",
        "symbol": "USDC",
        "decimals": 6,
        "price_id": None,
    },
]


class ProviderError(Exception):
    pass


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise ProviderError("Provider redirect refused.")


def fetch_json(url, payload=None, headers=None):
    if urlparse(url).scheme != "https" or not urlparse(url).hostname:
        raise ProviderError("Provider requires an HTTPS URL.")
    request = Request(
        url,
        data=json.dumps(payload).encode() if payload is not None else None,
        headers={
            "Content-Type": "application/json",
            "User-Agent": "WalletGuard/0.2",
            **(headers or {}),
        },
    )
    try:
        with build_opener(NoRedirect).open(request, timeout=8) as response:
            raw = response.read(2_000_001)
        if len(raw) > 2_000_000:
            raise ProviderError("Provider response is too large.")
        return json.loads(raw)
    except (URLError, TimeoutError, OSError, ValueError) as exc:
        # Never expose provider URLs, which may contain credentials.
        raise ProviderError("Provider unavailable or returned invalid JSON.") from exc


def uint(value, bits=256):
    if not isinstance(value, str) or not value.startswith("0x"):
        raise ProviderError("Invalid RPC integer.")
    try:
        number = int(value, 16)
    except ValueError as exc:
        raise ProviderError("Invalid RPC integer.") from exc
    if not 0 <= number < 2**bits:
        raise ProviderError("RPC integer out of range.")
    return number


def rpc_batch(url, calls):
    if len(calls) > 50:
        return [
            value
            for start in range(0, len(calls), 50)
            for value in rpc_batch(url, calls[start : start + 50])
        ]
    payload = [
        {"jsonrpc": "2.0", "id": i, "method": method, "params": params}
        for i, (method, params) in enumerate(calls)
    ]
    try:
        result = fetch_json(url, payload)
    except ProviderError:
        return [_rpc_single(url, method, params) for method, params in calls]
    valid_batch = (
        isinstance(result, list)
        and len(result) == len(calls)
        and all(isinstance(item, dict) and type(item.get("id")) is int for item in result)
    )
    if valid_batch:
        by_id = {item["id"]: item for item in result}
        valid_batch = set(by_id) == set(range(len(calls))) and all(
            "error" not in item and "result" in item for item in result
        )
        if valid_batch:
            return [by_id[i]["result"] for i in range(len(calls))]
    # Some public RPC gateways intermittently reject JSON-RPC batches while
    # accepting the same read calls individually. Reissue the bounded reads
    # one at a time before surfacing a provider error.
    return [_rpc_single(url, method, params) for method, params in calls]


def _rpc_single(url, method, params):
    result = fetch_json(
        url,
        {"jsonrpc": "2.0", "id": 0, "method": method, "params": params},
    )
    if not isinstance(result, dict) or result.get("id") != 0:
        raise ProviderError("Invalid RPC response.")
    if "error" in result or "result" not in result:
        raise ProviderError("RPC request was rejected.")
    return result["result"]


def verified_rpc(chain_id):
    url = current_app.config[CHAINS[chain_id]["rpc_key"]]
    if not url:
        raise ProviderError("RPC provider is not configured.")
    verify_chain(url, chain_id)
    return url


def verify_chain(url, chain_id):
    if uint(rpc_batch(url, [("eth_chainId", [])])[0]) != chain_id:
        raise ProviderError("RPC provider is connected to the wrong chain.")


def chain_catalog():
    return [
        {
            "chain_id": chain_id,
            "name": info["name"],
            "symbol": info["symbol"],
            "explorer": info["explorer"],
            "configured": bool(current_app.config[info["rpc_key"]]),
            "testnet": chain_id == 11155111,
        }
        for chain_id, info in CHAINS.items()
    ]


def market_prices():
    def load():
        headers = {}
        key = current_app.config["COINGECKO_API_KEY"]
        if key:
            headers["x-cg-demo-api-key"] = key
        result = fetch_json(
            "https://api.coingecko.com/api/v3/simple/price?ids=ethereum,polygon-ecosystem-token,usd-coin&vs_currencies=usd",
            headers=headers,
        )
        prices = {}
        for name in ("ethereum", "polygon-ecosystem-token", "usd-coin"):
            try:
                price = Decimal(str(result[name]["usd"]))
                if price.is_finite() and 0 < price < Decimal("1e12"):
                    prices[name] = str(price)
            except (KeyError, TypeError, InvalidOperation):
                continue
        return {"prices": prices, "as_of": datetime.now(UTC).isoformat()}

    try:
        return cached("prices", "prices:coingecko:v1", load, ttl=60)
    except ProviderError:
        return {"prices": {}, "as_of": None}


def live_snapshot(addresses, tokens=None):
    config = dict(current_app.config)
    tokens = tokens if tokens is not None else []

    def read_chain(item):
        chain_id, info = item
        status = {
            "chain_id": chain_id,
            "chain": info["name"],
            "status": "unavailable",
            "block_number": None,
            "as_of": datetime.now(UTC).isoformat(),
        }
        url = config[info["rpc_key"]]
        if not url:
            return {**status, "detail": "RPC provider is not configured."}, [], {}
        try:
            verify_chain(url, chain_id)
            block = rpc_batch(url, [("eth_blockNumber", [])])[0]
            block_number = uint(block)
            balances = rpc_batch(
                url, [("eth_getBalance", [address, block]) for address in addresses]
            )
            wallet_holdings = {address.lower(): [] for address in addresses}
            with localcontext() as ctx:
                ctx.prec = 100
                quantities = [Decimal(uint(value)) / Decimal(10**18) for value in balances]
                quantity = sum(quantities, Decimal(0))
            for address, wallet_quantity in zip(addresses, quantities, strict=True):
                wallet_holdings[address.lower()].append(
                    {
                        "chain_id": chain_id,
                        "chain": info["name"],
                        "symbol": info["symbol"],
                        "token_address": "native",
                        "quantity": str(wallet_quantity),
                        "price_id": info["price_id"],
                    }
                )
            holdings = [
                {
                    "chain_id": chain_id,
                    "chain": info["name"],
                    "symbol": info["symbol"],
                    "token_address": "native",
                    "quantity": str(quantity),
                    "price_id": info["price_id"],
                }
            ]
            errors = []
            for token in tokens:
                if token["chain_id"] != chain_id:
                    continue
                try:
                    balances = rpc_batch(
                        url,
                        [
                            (
                                "eth_call",
                                [
                                    {
                                        "to": token["address"],
                                        "data": "0x70a08231" + address[2:].zfill(64),
                                    },
                                    block,
                                ],
                            )
                            for address in addresses
                        ],
                    )
                    with localcontext() as ctx:
                        ctx.prec = 100
                        quantities = [
                            Decimal(uint(value)) / Decimal(10 ** token["decimals"])
                            for value in balances
                        ]
                        quantity = sum(quantities, Decimal(0))
                    if quantity:
                        for address, wallet_quantity in zip(addresses, quantities, strict=True):
                            if wallet_quantity:
                                wallet_holdings[address.lower()].append(
                                    {
                                        "chain_id": chain_id,
                                        "chain": info["name"],
                                        "symbol": token["symbol"],
                                        "token_address": token["address"],
                                        "quantity": str(wallet_quantity),
                                        "price_id": token.get("price_id"),
                                    }
                                )
                        holdings.append(
                            {
                                "chain_id": chain_id,
                                "chain": info["name"],
                                "symbol": token["symbol"],
                                "token_address": token["address"],
                                "quantity": str(quantity),
                                "price_id": token.get("price_id"),
                            }
                        )
                except ProviderError:
                    errors.append(token["symbol"])
            return (
                {
                    **status,
                    "status": "partial" if errors else "ok",
                    "block_number": block_number,
                    "detail": "Native + catalog/watched ERC-20 balances."
                    + (" Unavailable tokens: " + ", ".join(errors) if errors else ""),
                },
                holdings,
                wallet_holdings,
            )
        except ProviderError as exc:
            return {**status, "detail": str(exc)}, [], {}

    if not addresses:
        return {
            "holdings": [],
            "wallet_holdings": {},
            "networks": [],
            "as_of": datetime.now(UTC).isoformat(),
        }
    identity = json.dumps(
        [sorted(addresses), tokens, [config[info["rpc_key"]] for info in CHAINS.values()]]
    )
    key = "live:tokens:v3:" + hashlib.sha256(identity.encode()).hexdigest()

    def load():
        with ThreadPoolExecutor(max_workers=3) as pool:
            results = list(pool.map(read_chain, CHAINS.items()))
        return {
            "networks": [status for status, _, _ in results],
            "holdings": [holding for _, holdings, _ in results for holding in holdings],
            "wallet_holdings": {
                address: holdings
                for _, _, wallet_holdings in results
                for address, holdings in wallet_holdings.items()
            },
            "as_of": datetime.now(UTC).isoformat(),
        }

    snapshot = cached("live_balances", key, load)
    prices = market_prices() if snapshot["holdings"] else {"prices": {}, "as_of": None}

    def with_prices(holding):
        price_id = holding.get("price_id")
        price = "0" if holding["chain_id"] == 11155111 else prices["prices"].get(price_id)
        with localcontext() as ctx:
            ctx.prec = 100
            value = (
                str(Decimal(holding["quantity"]) * Decimal(price)) if price is not None else None
            )
        return {**holding, "price_usd": price, "value_usd": value}

    holdings = [with_prices(holding) for holding in snapshot["holdings"]]
    wallet_holdings = {
        address: [with_prices(holding) for holding in entries]
        for address, entries in snapshot["wallet_holdings"].items()
    }
    return {
        **snapshot,
        "holdings": holdings,
        "wallet_holdings": wallet_holdings,
        "price_as_of": prices["as_of"],
    }
