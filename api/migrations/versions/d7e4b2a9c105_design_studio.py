"""Phase 7 design studio: designs, votes and reports for the Trend Board

Revision ID: d7e4b2a9c105
Revises: c3a91f0d6e21
Create Date: 2026-12-03
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = 'd7e4b2a9c105'
down_revision: Union[str, Sequence[str], None] = 'c3a91f0d6e21'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'designs',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('user_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
        sa.Column('name', sa.String(60), nullable=False),
        sa.Column('params', sa.JSON(), nullable=False),
        sa.Column('thumb', sa.String(80)),
        sa.Column('published_at', sa.DateTime()),
        sa.Column('remix_of', sa.Integer(), sa.ForeignKey('designs.id', ondelete='SET NULL')),
        sa.Column('hidden', sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.Column('updated_at', sa.DateTime(), nullable=False),
    )
    op.create_index('ix_designs_user_id', 'designs', ['user_id'])
    op.create_index('ix_designs_published_at', 'designs', ['published_at'])
    op.create_index('ix_designs_remix_of', 'designs', ['remix_of'])
    op.create_table(
        'design_votes',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('design_id', sa.Integer(), sa.ForeignKey('designs.id', ondelete='CASCADE'), nullable=False),
        sa.Column('user_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.UniqueConstraint('design_id', 'user_id', name='uq_design_vote'),
    )
    op.create_index('ix_design_votes_design_id', 'design_votes', ['design_id'])
    op.create_index('ix_design_votes_user_id', 'design_votes', ['user_id'])
    op.create_index('ix_design_votes_created_at', 'design_votes', ['created_at'])
    op.create_table(
        'design_reports',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('design_id', sa.Integer(), sa.ForeignKey('designs.id', ondelete='CASCADE'), nullable=False),
        sa.Column('user_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
        sa.Column('reason', sa.String(20), nullable=False),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.UniqueConstraint('design_id', 'user_id', name='uq_design_report'),
    )
    op.create_index('ix_design_reports_design_id', 'design_reports', ['design_id'])
    op.create_index('ix_design_reports_user_id', 'design_reports', ['user_id'])


def downgrade() -> None:
    op.drop_table('design_reports')
    op.drop_table('design_votes')
    op.drop_index('ix_designs_remix_of', 'designs')
    op.drop_index('ix_designs_published_at', 'designs')
    op.drop_index('ix_designs_user_id', 'designs')
    op.drop_table('designs')
