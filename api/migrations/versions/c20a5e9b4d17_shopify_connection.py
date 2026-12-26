"""Shopify connection: brands' shops, order numbers and webhook deliveries seen (Phase 20)

Revision ID: c20a5e9b4d17
Revises: b18d4e2f7a31
Create Date: 2026-12-22 10:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'c20a5e9b4d17'
down_revision: Union[str, Sequence[str], None] = 'b18d4e2f7a31'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'shopify_connections',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('brand_id', sa.Integer(), nullable=False),
        sa.Column('shop', sa.String(length=120), nullable=False),
        sa.Column('scopes', sa.String(length=200), nullable=False),
        sa.Column('token_enc', sa.Text(), nullable=True),
        sa.Column('token_expires_at', sa.DateTime(), nullable=True),
        sa.Column('refresh_enc', sa.Text(), nullable=True),
        sa.Column('refresh_expires_at', sa.DateTime(), nullable=True),
        sa.Column('status', sa.String(length=12), nullable=False),
        sa.Column('connected_at', sa.DateTime(), nullable=False),
        sa.Column('last_event_at', sa.DateTime(), nullable=True),
        sa.Column('last_sync_at', sa.DateTime(), nullable=True),
        sa.Column('orders_seen', sa.Integer(), nullable=False),
        sa.Column('last_error', sa.String(length=300), nullable=True),
        sa.ForeignKeyConstraint(['brand_id'], ['brands.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('brand_id'),
        sa.UniqueConstraint('shop'),
    )
    op.create_table(
        'shopify_orders',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('brand_id', sa.Integer(), nullable=False),
        sa.Column('order_id', sa.BigInteger(), nullable=False),
        sa.Column('name', sa.String(length=64), nullable=False),
        sa.Column('updated_at', sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(['brand_id'], ['brands.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('brand_id', 'order_id', name='uq_shopify_order'),
    )
    op.create_table(
        'shopify_events',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('webhook_id', sa.String(length=80), nullable=False),
        sa.Column('topic', sa.String(length=40), nullable=False),
        sa.Column('shop', sa.String(length=120), nullable=False),
        sa.Column('received_at', sa.DateTime(), nullable=False),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('webhook_id'),
    )
    op.create_index('ix_shopify_events_received_at', 'shopify_events', ['received_at'])


def downgrade() -> None:
    op.drop_index('ix_shopify_events_received_at', table_name='shopify_events')
    op.drop_table('shopify_events')
    op.drop_table('shopify_orders')
    op.drop_table('shopify_connections')
