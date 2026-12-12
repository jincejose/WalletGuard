"""Token watchlists, asset-specific trades and durable tax exports."""

import sqlalchemy as sa
from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = depends_on = None


def upgrade():
    op.add_column(
        "trades", sa.Column("token_address", sa.String(42), nullable=False, server_default="native")
    )
    op.create_table(
        "watched_tokens",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("chain_id", sa.Integer(), nullable=False),
        sa.Column("address", sa.String(42), nullable=False),
        sa.Column("symbol", sa.String(32), nullable=False),
        sa.Column("decimals", sa.Integer(), nullable=False),
        sa.UniqueConstraint("user_id", "chain_id", "address", name="uq_token_owner"),
    )
    op.create_index("ix_watched_tokens_user_id", "watched_tokens", ["user_id"])
    op.create_table(
        "tax_exports",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("year", sa.Integer(), nullable=False),
        sa.Column("payload", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
    )
    op.create_index("ix_tax_exports_user_id", "tax_exports", ["user_id"])


def downgrade():
    op.drop_table("tax_exports")
    op.drop_table("watched_tokens")
    op.drop_column("trades", "token_address")
