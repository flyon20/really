"""Warehouse, location inventory and immutable pick receipts."""

import sqlalchemy as sa
from alembic import op

revision = "0001"
down_revision = None


def upgrade():
    op.create_table(
        "warehouses",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("name", sa.String(80), nullable=False),
        sa.Column("width", sa.Integer(), nullable=False),
        sa.Column("height", sa.Integer(), nullable=False),
        sa.Column("cell_size", sa.Float(), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.CheckConstraint("width >= 4 AND height >= 4"),
    )
    op.create_table(
        "locations",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("warehouse_id", sa.Integer(), sa.ForeignKey("warehouses.id"), nullable=False),
        sa.Column("x", sa.Integer(), nullable=False),
        sa.Column("y", sa.Integer(), nullable=False),
        sa.Column("storage_type", sa.String(16), nullable=False),
        sa.Column("aisle_id", sa.String(32)),
        sa.Column("direction", sa.String(24), nullable=False),
        sa.Column("picking_priority", sa.Integer(), nullable=False),
        sa.Column("inventory", sa.JSON(), nullable=False),
        sa.UniqueConstraint("warehouse_id", "x", "y", name="uq_location_coordinate"),
        sa.CheckConstraint("x >= 0 AND y >= 0"),
        sa.CheckConstraint("picking_priority >= 0"),
    )
    op.create_index("ix_locations_warehouse_id", "locations", ["warehouse_id"])
    op.create_table(
        "pick_runs",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("warehouse_id", sa.Integer(), sa.ForeignKey("warehouses.id"), nullable=False),
        sa.Column("idempotency_key", sa.String(64), nullable=False),
        sa.Column("order_hash", sa.String(64), nullable=False),
        sa.Column("result", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.UniqueConstraint("warehouse_id", "idempotency_key", name="uq_pick_request"),
    )
    op.create_index("ix_pick_runs_warehouse_id", "pick_runs", ["warehouse_id"])


def downgrade():
    op.drop_table("pick_runs")
    op.drop_table("locations")
    op.drop_table("warehouses")
