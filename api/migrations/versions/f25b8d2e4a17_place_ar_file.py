"""Place mode: a plain (uncompressed) copy of each model for phone AR viewers

Revision ID: f25b8d2e4a17
Revises: e25a7c3b9d41
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = 'f25b8d2e4a17'
down_revision: Union[str, Sequence[str], None] = 'e25a7c3b9d41'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column('place_products', sa.Column('ar_file', sa.String(64)))


def downgrade() -> None:
    op.drop_column('place_products', 'ar_file')
