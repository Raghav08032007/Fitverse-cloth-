"""Place mode: true-size 3D products and saved rooms

Revision ID: e25a7c3b9d41
Revises: d24f6a1c8e30
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = 'e25a7c3b9d41'
down_revision: Union[str, Sequence[str], None] = 'd24f6a1c8e30'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        'place_products',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('brand_id', sa.Integer(), sa.ForeignKey('brands.id', ondelete='CASCADE'), nullable=False),
        sa.Column('sku', sa.String(64), nullable=False),
        sa.Column('name', sa.String(120), nullable=False),
        sa.Column('kind', sa.String(16), nullable=False),
        sa.Column('mount', sa.String(8), nullable=False),
        sa.Column('width_cm', sa.Float(), nullable=False),
        sa.Column('depth_cm', sa.Float(), nullable=False),
        sa.Column('height_cm', sa.Float(), nullable=False),
        sa.Column('price_inr', sa.Integer()),
        sa.Column('screen_inches', sa.Float()),
        sa.Column('model_file', sa.String(64)),
        sa.Column('model_bytes', sa.Integer()),
        sa.Column('model_check', sa.JSON()),
        sa.Column('photo', sa.String(64)),
        sa.Column('parts', sa.JSON()),
        sa.Column('hotspots', sa.JSON()),
        sa.Column('variants', sa.JSON()),
        sa.Column('specs', sa.JSON()),
        sa.Column('status', sa.String(10), nullable=False, server_default='draft'),
        sa.Column('approved_at', sa.DateTime()),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.Column('updated_at', sa.DateTime(), nullable=False),
        sa.UniqueConstraint('brand_id', 'sku', name='uq_place_brand_sku'),
    )
    op.create_index('ix_place_products_brand_id', 'place_products', ['brand_id'])
    op.create_table(
        'place_rooms',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('share_id', sa.String(16), nullable=False, unique=True),
        sa.Column('user_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='SET NULL')),
        sa.Column('name', sa.String(80), nullable=False),
        sa.Column('room', sa.JSON(), nullable=False),
        sa.Column('items', sa.JSON(), nullable=False),
        sa.Column('edit_hash', sa.String(64), nullable=False),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.Column('updated_at', sa.DateTime(), nullable=False),
    )
    op.create_index('ix_place_rooms_user_id', 'place_rooms', ['user_id'])


def downgrade() -> None:
    op.drop_table('place_rooms')
    op.drop_table('place_products')
