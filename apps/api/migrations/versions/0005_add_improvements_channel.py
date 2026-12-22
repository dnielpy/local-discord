"""Add the #mejoras text channel to existing servers."""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0005"
down_revision: str | None = "0004"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

IMPROVEMENTS_TOPIC = "Cuenta aquí las mejoras que se te ocurran y los fallos que encuentres"


def upgrade() -> None:
    op.execute(
        sa.text(
            "INSERT INTO channels (name, kind, topic, position) "
            "SELECT 'mejoras', 'text', :topic, COALESCE(MAX(position), -1) + 1 FROM channels "
            "HAVING COUNT(*) > 0 AND NOT EXISTS (SELECT 1 FROM channels WHERE name = 'mejoras' AND kind = 'text')"
        ).bindparams(topic=IMPROVEMENTS_TOPIC)
    )


def downgrade() -> None:
    op.execute("DELETE FROM channels WHERE name = 'mejoras' AND kind = 'text' AND created_by IS NULL")
