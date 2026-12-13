from marshmallow import Schema, fields, validate


class RegistrationSchema(Schema):
    email = fields.Email(required=True, validate=validate.Length(max=254))
    password = fields.String(
        required=True, load_only=True, validate=validate.Length(min=12, max=128)
    )


class LoginSchema(Schema):
    email = fields.Email(required=True, validate=validate.Length(max=254))
    password = fields.String(
        required=True, load_only=True, validate=validate.Length(min=1, max=128)
    )


class UserSchema(Schema):
    id = fields.String(required=True)
    email = fields.String(required=True)


class SessionSchema(Schema):
    access_token = fields.String(required=True)
    refresh_token = fields.String(required=True)
    user = fields.Nested(UserSchema, required=True)


class WalletInputSchema(Schema):
    address = fields.String(required=True, validate=validate.Regexp(r"^0x[a-fA-F0-9]{40}$"))
    label = fields.String(required=True, validate=validate.Length(min=1, max=80))


class WalletSchema(Schema):
    id = fields.String(required=True)
    address = fields.String(required=True)
    label = fields.String(required=True)


class HoldingSchema(Schema):
    chain_id = fields.Integer(required=True)
    chain = fields.String(required=True)
    symbol = fields.String(required=True)
    quantity = fields.String(required=True)
    price_usd = fields.String(required=True, allow_none=True)
    value_usd = fields.String(required=True, allow_none=True)
    token_address = fields.String()
    average_buy_price_usd = fields.String(allow_none=True)
    net_profit_loss_usd = fields.String(allow_none=True)
    accounting_coverage = fields.String()


class PortfolioSchema(Schema):
    wallets = fields.List(fields.Nested(WalletSchema), required=True)
    wallet_breakdown = fields.List(fields.Dict(), required=True)
    holdings = fields.List(fields.Nested(HoldingSchema), required=True)
    total_value_usd = fields.String(required=True)
    simulated = fields.Boolean(required=True)
    as_of = fields.String(required=True)
    coverage = fields.String(required=True)
    networks = fields.List(fields.Dict())
    price_as_of = fields.String(allow_none=True)
    total_is_partial = fields.Boolean()


class RuntimeSchema(Schema):
    demo_mode = fields.Boolean(required=True)
    phase = fields.String(required=True)
    walletconnect_project_id = fields.String()


class SourceSchema(Schema):
    source = fields.String(validate=validate.OneOf(["demo", "live"]))


class ApprovalInputSchema(Schema):
    wallet_id = fields.UUID(required=True)
    chain_id = fields.Integer(required=True, validate=validate.OneOf([1, 137, 11155111]))
    token = fields.String(required=True, validate=validate.Regexp(r"^0x[a-fA-F0-9]{40}$"))
    spender = fields.String(required=True, validate=validate.Regexp(r"^0x[a-fA-F0-9]{40}$"))


class TradeInputSchema(Schema):
    token_address = fields.String(
        load_default="native", validate=validate.Regexp(r"^(native|0x[a-fA-F0-9]{40})$")
    )
    chain_id = fields.Integer(required=True, validate=validate.OneOf([1, 137]))
    side = fields.String(required=True, validate=validate.OneOf(["buy", "sell"]))
    quantity = fields.String(
        required=True, validate=validate.Regexp(r"^(?:0|[1-9][0-9]{0,14})(?:\.[0-9]{1,18})?$")
    )
    total_usd = fields.String(
        required=True, validate=validate.Regexp(r"^(?:0|[1-9][0-9]{0,14})(?:\.[0-9]{1,18})?$")
    )
    fee_usd = fields.String(
        load_default="0", validate=validate.Regexp(r"^(?:0|[1-9][0-9]{0,14})(?:\.[0-9]{1,18})?$")
    )
    occurred_at = fields.AwareDateTime(required=True)


class ChainsSchema(Schema):
    chains = fields.List(fields.Dict(), required=True)


class AccountingSchema(Schema):
    method = fields.String()
    currency = fields.String()
    trades = fields.List(fields.Dict())
    summary = fields.List(fields.Dict())
    coverage = fields.String()


class ApprovalSchema(Schema):
    chain_id = fields.Integer()
    owner = fields.String()
    token = fields.String()
    spender = fields.String()
    allowance_raw = fields.String()
    risk = fields.String()
    reasons = fields.List(fields.String())
    block_number = fields.Integer()
    checked_at = fields.String()
    revoke_transaction = fields.Dict(allow_none=True)
    coverage = fields.String()
    risk_score = fields.Integer()
    verification_status = fields.String()
    blocklisted = fields.Boolean()
    simulated = fields.Boolean()
    personal_blocklisted = fields.Boolean()
    registry_check_status = fields.String()


class DiscoverySchema(Schema):
    wallet_id = fields.UUID(required=True)
    chain_id = fields.Integer(required=True, validate=validate.OneOf([1, 137, 11155111]))
    from_block = fields.Integer(load_default=None, allow_none=True, validate=validate.Range(min=0))
    source = fields.String(load_default="live", validate=validate.OneOf(["live", "demo"]))


class TokenInputSchema(Schema):
    chain_id = fields.Integer(required=True, validate=validate.OneOf([1, 137, 11155111]))
    address = fields.String(required=True, validate=validate.Regexp(r"^0x[a-fA-F0-9]{40}$"))


class TaxYearSchema(Schema):
    year = fields.Integer(required=True, strict=True, validate=validate.Range(min=1970, max=2100))


class ObjectSchema(Schema):
    data = fields.Raw(required=True)
