"""published size charts of brands not on FitVerse (Phase 17)

Revision ID: a17c3b8e5d20
Revises: 336decb1593c
Create Date: 2026-12-21 10:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'a17c3b8e5d20'
down_revision: Union[str, Sequence[str], None] = '336decb1593c'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'chart_brands',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('slug', sa.String(length=60), nullable=False),
        sa.Column('name', sa.String(length=80), nullable=False),
        sa.Column('website', sa.String(length=200), nullable=True),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.Column('updated_at', sa.DateTime(), nullable=False),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('slug'),
    )
    op.create_table(
        'published_charts',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('brand_id', sa.Integer(), nullable=False),
        sa.Column('title', sa.String(length=80), nullable=False),
        sa.Column('category', sa.String(length=20), nullable=False),
        sa.Column('audience', sa.String(length=6), nullable=False),
        sa.Column('measure', sa.String(length=7), nullable=False),
        sa.Column('unit', sa.String(length=2), nullable=False),
        sa.Column('flat', sa.Boolean(), server_default='0', nullable=False),
        sa.Column('rows', sa.JSON(), nullable=False),
        sa.Column('sizes', sa.JSON(), nullable=False),
        sa.Column('fit_note', sa.String(length=300), nullable=True),
        sa.Column('source_url', sa.String(length=300), nullable=False),
        sa.Column('copied_on', sa.DateTime(), nullable=False),
        sa.Column('entered_by', sa.String(length=254), nullable=False),
        sa.Column('status', sa.String(length=5), nullable=False),
        sa.Column('learned_cm', sa.Float(), server_default='0', nullable=False),
        sa.Column('learned_estimate', sa.Float(), nullable=True),
        sa.Column('learned_low', sa.Float(), nullable=True),
        sa.Column('learned_high', sa.Float(), nullable=True),
        sa.Column('learned_reports', sa.Integer(), server_default='0', nullable=False),
        sa.Column('learned_at', sa.DateTime(), nullable=True),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.Column('updated_at', sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(['brand_id'], ['chart_brands.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index('ix_published_charts_brand_id', 'published_charts', ['brand_id'])


def downgrade() -> None:
    op.drop_index('ix_published_charts_brand_id', table_name='published_charts')
    op.drop_table('published_charts')
    op.drop_table('chart_brands')
