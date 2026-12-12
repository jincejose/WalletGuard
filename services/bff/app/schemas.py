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
    price_usd = fields.String(required=True)
    value_usd = fields.String(required=True)


class PortfolioSchema(Schema):
    wallets = fields.List(fields.Nested(WalletSchema), required=True)
    holdings = fields.List(fields.Nested(HoldingSchema), required=True)
    total_value_usd = fields.String(required=True)
    simulated = fields.Boolean(required=True)
    as_of = fields.String(required=True)
    coverage = fields.String(required=True)


class RuntimeSchema(Schema):
    demo_mode = fields.Boolean(required=True)
    phase = fields.String(required=True)
