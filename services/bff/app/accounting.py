"""Decimal FIFO accounting for manually entered native-asset trades."""

from collections import defaultdict, deque
from decimal import Decimal, localcontext


class LedgerError(Exception):
    pass


def fifo(trades):
    with localcontext() as ctx:
        ctx.prec = 80
        return _fifo(trades)


def _fifo(trades):
    lots = defaultdict(deque)
    realized = defaultdict(lambda: Decimal(0))
    rows = []
    for trade in sorted(trades, key=lambda entry: (entry.occurred_at, entry.id)):
        chain = (trade.chain_id, trade.token_address)
        quantity = Decimal(trade.quantity)
        gross = Decimal(trade.total_usd)
        fees = Decimal(trade.fee_usd)
        basis = Decimal(0)
        gain = None
        if trade.side == "buy":
            lots[chain].append([quantity, gross + fees])
        else:
            available = sum((lot[0] for lot in lots[chain]), Decimal(0))
            if quantity > available:
                raise LedgerError("A sale exceeds earlier recorded acquisitions on this network.")
            remaining = quantity
            while remaining:
                lot = lots[chain][0]
                used = min(remaining, lot[0])
                cost = lot[1] if used == lot[0] else lot[1] * used / lot[0]
                basis += cost
                lot[0] -= used
                lot[1] -= cost
                remaining -= used
                if not lot[0]:
                    lots[chain].popleft()
            gain = gross - fees - basis
            realized[chain] += gain
        rows.append(
            {
                "id": trade.id,
                "chain_id": chain[0],
                "token_address": chain[1],
                "side": trade.side,
                "quantity": str(quantity),
                "total_usd": str(gross),
                "fee_usd": str(fees),
                "occurred_at": trade.occurred_at.isoformat() + "Z",
                "cost_basis_usd": str(basis) if gain is not None else None,
                "realized_gain_usd": str(gain) if gain is not None else None,
            }
        )
    summary = []
    for chain in sorted(lots):
        quantity = sum((lot[0] for lot in lots[chain]), Decimal(0))
        basis = sum((lot[1] for lot in lots[chain]), Decimal(0))
        summary.append(
            {
                "chain_id": chain[0],
                "token_address": chain[1],
                "quantity": str(quantity),
                "remaining_cost_usd": str(basis),
                "average_buy_price_usd": str(basis / quantity) if quantity else None,
                "realized_gain_usd": str(realized[chain]),
            }
        )
    return {
        "method": "FIFO",
        "currency": "USD",
        "trades": rows,
        "summary": summary,
        "coverage": (
            "User-entered asset trades only; not a complete on-chain history or "
            "jurisdiction-specific tax return. Buy fees increase basis; sell fees reduce "
            "proceeds. Transfers are not sales. Sepolia is excluded."
        ),
    }


def enrich_holdings(holdings, trades):
    """Moving weighted-average portfolio basis; FIFO tax reporting stays independent."""
    positions = defaultdict(lambda: [Decimal(0), Decimal(0), Decimal(0)])
    with localcontext() as ctx:
        ctx.prec = 80
        for trade in sorted(trades, key=lambda item: (item.occurred_at, item.id)):
            position = positions[(trade.chain_id, trade.token_address)]
            quantity, gross, fees = map(Decimal, (trade.quantity, trade.total_usd, trade.fee_usd))
            if trade.side == "buy":
                position[0] += quantity
                position[1] += gross + fees
            elif position[0]:
                cost = position[1] * quantity / position[0]
                position[0] -= quantity
                position[1] -= cost
                position[2] += gross - fees - cost
        for holding in holdings:
            key = (holding["chain_id"], holding.get("token_address", "native"))
            quantity, basis, realized = positions[key]
            complete = quantity > 0 and quantity == Decimal(holding["quantity"])
            holding["average_buy_price_usd"] = str(basis / quantity) if complete else None
            value = holding["value_usd"]
            holding["net_profit_loss_usd"] = (
                str(Decimal(value) - basis + realized) if complete and value is not None else None
            )
            holding["accounting_coverage"] = (
                "Weighted-average basis including fees; net P/L includes recorded realized gains."
                if complete
                else "Acquisition history missing or quantity differs from watched holdings."
            )
    return holdings
