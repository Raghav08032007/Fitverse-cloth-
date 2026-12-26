"""Phase 6 complete look: style profiles, saved looks, looks on family boards

Revision ID: c3a91f0d6e21
Revises: 97be0e1a167c
Create Date: 2026-12-03
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = 'c3a91f0d6e21'
down_revision: Union[str, Sequence[str], None] = '97be0e1a167c'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'style_profiles',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('user_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False, unique=True),
        sa.Column('tone', sa.Integer(), nullable=False),
        sa.Column('tone_estimate', sa.Integer()),
        sa.Column('undertone', sa.String(8), nullable=False),
        sa.Column('answers', sa.JSON()),
        sa.Column('face_shape', sa.String(10)),
        sa.Column('ratios', sa.JSON()),
        sa.Column('updated_at', sa.DateTime(), nullable=False),
    )
    op.create_table(
        'saved_looks',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('user_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
        sa.Column('name', sa.String(60), nullable=False),
        sa.Column('occasion', sa.String(12)),
        sa.Column('item_ids', sa.JSON(), nullable=False),
        sa.Column('accessories', sa.JSON(), nullable=False),
        sa.Column('hair', sa.JSON()),
        sa.Column('makeup', sa.JSON()),
        sa.Column('photo', sa.String(80)),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.Column('updated_at', sa.DateTime(), nullable=False),
    )
    op.create_index('ix_saved_looks_user_id', 'saved_looks', ['user_id'])
    op.add_column('board_entries', sa.Column('look_id', sa.Integer(), nullable=True))
    op.create_index('ix_board_entries_look_id', 'board_entries', ['look_id'])
    op.create_foreign_key('fk_board_entries_look', 'board_entries', 'saved_looks', ['look_id'], ['id'], ondelete='CASCADE')


def downgrade() -> None:
    op.drop_constraint('fk_board_entries_look', 'board_entries', type_='foreignkey')
    op.drop_index('ix_board_entries_look_id', 'board_entries')
    op.drop_column('board_entries', 'look_id')
    op.drop_index('ix_saved_looks_user_id', 'saved_looks')
    op.drop_table('saved_looks')
    op.drop_table('style_profiles')
