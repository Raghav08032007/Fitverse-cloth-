"""Map positions as DOUBLE: MySQL FLOAT is read back with ~6 significant digits (~10 m)

Revision ID: e1b4c7d2a903
Revises: d5e80f3c1af2
Create Date: 2026-12-04 16:10:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'e1b4c7d2a903'
down_revision: Union[str, Sequence[str], None] = 'd5e80f3c1af2'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

COLUMNS = (("tailors", False), ("pincodes", True))


def upgrade() -> None:
    for table, nullable in COLUMNS:
        for col in ("lat", "lng"):
            op.alter_column(table, col, existing_type=sa.Float(), type_=sa.Double(), existing_nullable=nullable)


def downgrade() -> None:
    for table, nullable in COLUMNS:
        for col in ("lat", "lng"):
            op.alter_column(table, col, existing_type=sa.Double(), type_=sa.Float(), existing_nullable=nullable)
