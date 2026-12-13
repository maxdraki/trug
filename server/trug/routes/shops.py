"""Shops: standing, named views over the one list. See
docs/superpowers/specs/2026-12-13-shops.md."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

from trug.auth import Principal, person_only, principal
from trug.repo import ShopNameTaken

router = APIRouter(prefix="/api")


class ShopName(BaseModel):
    name: str


def _name_errors(fn, *args):
    """Map the repository's name errors onto HTTP: blank 422, taken 409."""
    try:
        return fn(*args)
    except ShopNameTaken:
        raise HTTPException(status_code=409, detail="A shop already has that name")
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e))


@router.get("/shops")
def list_shops(request: Request, user: Principal = Depends(principal)):
    return request.app.state.repo.list_shops()


@router.post("/shops", status_code=201)
def create_shop(body: ShopName, request: Request, user: Principal = Depends(person_only)):
    shop = _name_errors(request.app.state.repo.create_shop, body.name)
    request.app.state.bus.publish("shop_added", shop)
    return shop


@router.patch("/shops/{shop_id}")
def rename_shop(
    shop_id: str, body: ShopName, request: Request, user: Principal = Depends(person_only)
):
    shop = _name_errors(request.app.state.repo.rename_shop, shop_id, body.name)
    if shop is None:
        raise HTTPException(status_code=404, detail="Shop not found")
    request.app.state.bus.publish("shop_updated", shop)
    return shop


@router.delete("/shops/{shop_id}")
def delete_shop(shop_id: str, request: Request, user: Principal = Depends(person_only)):
    untagged = request.app.state.repo.delete_shop(shop_id)
    if untagged is None:
        raise HTTPException(status_code=404, detail="Shop not found")
    # One frame, not one per item: clients untag their own copies on it.
    request.app.state.bus.publish("shop_removed", {"id": shop_id})
    return {"untagged": untagged}
