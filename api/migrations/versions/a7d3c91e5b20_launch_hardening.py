"""Launch hardening: background jobs, anonymous usage counts, Realism QA checklist

Revision ID: a7d3c91e5b20
Revises: f25b8d2e4a17
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = 'a7d3c91e5b20'
down_revision: Union[str, Sequence[str], None] = 'f25b8d2e4a17'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        'jobs',
        sa.Column('id', sa.Integer, primary_key=True),
        sa.Column('kind', sa.String(30), nullable=False),
        sa.Column('payload', sa.JSON),
        sa.Column('status', sa.String(10), nullable=False),
        sa.Column('attempts', sa.Integer, nullable=False),
        sa.Column('max_attempts', sa.Integer, nullable=False),
        sa.Column('run_at', sa.DateTime, nullable=False),
        sa.Column('started_at', sa.DateTime),
        sa.Column('last_error', sa.String(300)),
        sa.Column('created_at', sa.DateTime, nullable=False),
        sa.Column('done_at', sa.DateTime),
    )
    op.create_index('ix_jobs_due', 'jobs', ['status', 'run_at'])
    op.create_table(
        'usage_daily',
        sa.Column('id', sa.Integer, primary_key=True),
        sa.Column('day', sa.DateTime, nullable=False),
        sa.Column('brand_id', sa.Integer, nullable=False),
        sa.Column('kind', sa.String(20), nullable=False),
        sa.Column('count', sa.Integer, nullable=False),
        sa.UniqueConstraint('day', 'brand_id', 'kind', name='uq_usage_day'),
    )
    op.create_table(
        'qa_releases',
        sa.Column('id', sa.Integer, primary_key=True),
        sa.Column('name', sa.String(40), nullable=False),
        sa.Column('created_by', sa.String(254), nullable=False),
        sa.Column('created_at', sa.DateTime, nullable=False),
        sa.Column('signed_off_by', sa.String(254)),
        sa.Column('signed_off_at', sa.DateTime),
    )
    op.create_table(
        'qa_checks',
        sa.Column('id', sa.Integer, primary_key=True),
        sa.Column('release_id', sa.Integer, sa.ForeignKey('qa_releases.id', ondelete='CASCADE'), nullable=False, index=True),
        sa.Column('area', sa.String(20), nullable=False),
        sa.Column('item', sa.String(120), nullable=False),
        sa.Column('how', sa.String(300), nullable=False),
        sa.Column('link', sa.String(300)),
        sa.Column('status', sa.String(6), nullable=False),
        sa.Column('note', sa.String(300)),
        sa.Column('reviewed_by', sa.String(254)),
        sa.Column('reviewed_at', sa.DateTime),
    )


def downgrade() -> None:
    op.drop_table('qa_checks')
    op.drop_table('qa_releases')
    op.drop_table('usage_daily')
    op.drop_index('ix_jobs_due', table_name='jobs')
    op.drop_table('jobs')
