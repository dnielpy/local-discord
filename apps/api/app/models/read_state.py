from datetime import datetime

from sqlalchemy import ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class ReadState(Base):
    __tablename__ = "read_states"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    conversation: Mapped[str] = mapped_column(String(64), primary_key=True)
    message_id: Mapped[int]
    updated_at: Mapped[datetime]
