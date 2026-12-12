"""P2 native-asset acquisition and disposal ledger."""

import sqlalchemy as sa
from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "trades",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("chain_id", sa.Integer(), nullable=False),
        sa.Column("side", sa.String(4), nullable=False),
        sa.Column("quantity", sa.String(60), nullable=False),
        sa.Column("total_usd", sa.String(60), nullable=False),
        sa.Column("fee_usd", sa.String(60), nullable=False),
        sa.Column("occurred_at", sa.DateTime(), nullable=False),
    )
    op.create_index("ix_trades_user_id", "trades", ["user_id"])


def downgrade():
    op.drop_index("ix_trades_user_id", table_name="trades")
    op.drop_table("trades")
