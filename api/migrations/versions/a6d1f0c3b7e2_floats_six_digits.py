"""Store FLOAT measurements with 6 significant digits so backups restore exactly.

mysqldump writes FLOAT columns with 6 significant digits; values saved with more came back
slightly different (e.g. 159.44342 -> 159.443) in the Phase 10 restore drill. New values are
rounded on save (db.six_digits); this rounds the ones already stored the same way.

Revision ID: a6d1f0c3b7e2
Revises: f43738e2e163
"""

from alembic import op

revision = "a6d1f0c3b7e2"
down_revision = "f43738e2e163"
branch_labels = None
depends_on = None

COLUMNS = {
    "body_profiles": ["height", "shoulder", "chest", "waist", "hip", "sleeve", "torso", "inseam", "outseam", "neck", "thigh"],
    "product_sizes": ["chest", "waist", "hip", "shoulder", "sleeve", "length", "inseam"],
}


def upgrade():
    for table, cols in COLUMNS.items():
        # CAST(FLOAT AS CHAR) is the same 6-digit text mysqldump writes
        sets = ", ".join(f"`{c}` = CAST(CAST(`{c}` AS CHAR) AS DOUBLE)" for c in cols)
        op.execute(f"UPDATE `{table}` SET {sets}")


def downgrade():
    pass    # the extra digits were below measurement precision; nothing to restore
