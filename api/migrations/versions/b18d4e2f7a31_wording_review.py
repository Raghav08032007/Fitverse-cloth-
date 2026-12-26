"""wording review: reviewers' languages, suggestions and approved wording (Phase 18)

Revision ID: b18d4e2f7a31
Revises: a17c3b8e5d20
Create Date: 2026-12-21 14:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'b18d4e2f7a31'
down_revision: Union[str, Sequence[str], None] = 'a17c3b8e5d20'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('users', sa.Column('review_langs', sa.String(length=20), nullable=True))
    op.create_table(
        'wording_suggestions',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('lang', sa.String(length=2), nullable=False),
        sa.Column('line_id', sa.String(length=120), nullable=False),
        sa.Column('key', sa.String(length=100), nullable=False),
        sa.Column('english', sa.Text(), nullable=False),
        sa.Column('before', sa.Text(), nullable=False),
        sa.Column('text', sa.Text(), nullable=False),
        sa.Column('note', sa.String(length=300), nullable=True),
        sa.Column('page', sa.String(length=200), nullable=True),
        sa.Column('user_id', sa.Integer(), nullable=True),
        sa.Column('status', sa.String(length=9), nullable=False),
        sa.Column('decided_by', sa.String(length=254), nullable=True),
        sa.Column('decided_at', sa.DateTime(), nullable=True),
        sa.Column('reason', sa.String(length=300), nullable=True),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='SET NULL'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index('ix_wording_suggestions_lang', 'wording_suggestions', ['lang'])
    op.create_index('ix_wording_suggestions_status', 'wording_suggestions', ['status'])
    op.create_index('ix_wording_suggestions_user_id', 'wording_suggestions', ['user_id'])
    op.create_table(
        'wording_lines',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('lang', sa.String(length=2), nullable=False),
        sa.Column('line_id', sa.String(length=120), nullable=False),
        sa.Column('key', sa.String(length=100), nullable=False),
        sa.Column('english', sa.Text(), nullable=False),
        sa.Column('before', sa.Text(), nullable=False),
        sa.Column('text', sa.Text(), nullable=False),
        sa.Column('suggestion_id', sa.Integer(), nullable=True),
        sa.Column('approved_by', sa.String(length=254), nullable=False),
        sa.Column('updated_at', sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(['suggestion_id'], ['wording_suggestions.id'], ondelete='SET NULL'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('lang', 'line_id', name='uq_wording_line'),
    )
    op.create_index('ix_wording_lines_lang', 'wording_lines', ['lang'])


def downgrade() -> None:
    op.drop_index('ix_wording_lines_lang', table_name='wording_lines')
    op.drop_table('wording_lines')
    op.drop_index('ix_wording_suggestions_user_id', table_name='wording_suggestions')
    op.drop_index('ix_wording_suggestions_status', table_name='wording_suggestions')
    op.drop_index('ix_wording_suggestions_lang', table_name='wording_suggestions')
    op.drop_table('wording_suggestions')
    op.drop_column('users', 'review_langs')
