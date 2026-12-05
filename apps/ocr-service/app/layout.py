"""Gabarit de fiche — miroir de packages/shared/src/template.ts."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

ScanField = Literal[
    "matricule", "full_name", "time_in", "time_out", "break", "absence", "overtime", "signature", "ignore"
]


class Box(BaseModel):
    x0: float = Field(ge=0, le=1)
    y0: float = Field(ge=0, le=1)
    x1: float = Field(ge=0, le=1)
    y1: float = Field(ge=0, le=1)

    @model_validator(mode="after")
    def _not_empty(self):
        if self.x1 <= self.x0 or self.y1 <= self.y0:
            raise ValueError("boîte vide")
        return self


class Column(BaseModel):
    key: str
    field: ScanField
    day: int | None = None
    x0: float = Field(ge=0, le=1)
    x1: float = Field(ge=0, le=1)


class ScanLayout(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    version: int = 1
    table: Box
    header_rows: int = Field(default=1, alias="headerRows", ge=0, le=5)
    row_count: int = Field(alias="rowCount", ge=1, le=80)
    columns: list[Column]
    night_shift: bool = Field(default=False, alias="nightShift")
