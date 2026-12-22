"""Store only the SHA-256 of session tokens.

Existing rows are hashed in place, so everyone stays signed in.
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0002"
down_revision: str | None = "0001"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.alter_column("sessions", "token", new_column_name="token_hash")
    op.execute("UPDATE sessions SET token_hash = encode(sha256(convert_to(token_hash, 'UTF8')), 'hex')")


def downgrade() -> None:
    # Hashes cannot be turned back into tokens: every session is dropped and users sign in again.
    op.execute("DELETE FROM sessions")
    op.alter_column("sessions", "token_hash", new_column_name="token")
