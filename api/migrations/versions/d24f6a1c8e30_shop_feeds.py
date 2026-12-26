"""Shop feeds: a shop's server sending orders with its secret key, for the feed status (Phase 24)

Revision ID: d24f6a1c8e30
Revises: c20a5e9b4d17
Create Date: 2026-12-22 12:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'd24f6a1c8e30'
down_revision: Union[str, Sequence[str], None] = 'c20a5e9b4d17'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'shop_feeds',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('brand_id', sa.Integer(), nullable=False),
        sa.Column('source', sa.String(length=20), nullable=False),
        sa.Column('version', sa.String(length=20), nullable=True),
        sa.Column('site', sa.String(length=120), nullable=True),
        sa.Column('key_mode', sa.String(length=4), nullable=True),
        sa.Column('first_seen_at', sa.DateTime(), nullable=False),
        sa.Column('last_seen_at', sa.DateTime(), nullable=False),
        sa.Column('last_ok_at', sa.DateTime(), nullable=True),
        sa.Column('last_order_at', sa.DateTime(), nullable=True),
        sa.Column('last_order_ref', sa.String(length=64), nullable=True),
        sa.Column('last_check_at', sa.DateTime(), nullable=True),
        sa.Column('messages', sa.Integer(), nullable=False),
        sa.Column('errors', sa.Integer(), nullable=False),
        sa.Column('last_error', sa.String(length=300), nullable=True),
        sa.Column('last_error_at', sa.DateTime(), nullable=True),
        sa.ForeignKeyConstraint(['brand_id'], ['brands.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('brand_id', 'source', name='uq_shop_feed'),
    )


def downgrade() -> None:
    op.drop_table('shop_feeds')
