from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import router as api_router
from app.core.config import settings
from app.database.session import init_db
from app.engines.rule_engine.loader import policy_engine
from app.services.audit_service import audit_service


@asynccontextmanager
async def lifespan(app: FastAPI):
    await init_db()
    policy_engine.load_policies()
    audit_service.semantic_engine.refresh_provider()
    yield


app = FastAPI(
    title=settings.APP_NAME,
    version=settings.APP_VERSION,
    description="Autonomous Voice Agent Safety & Compliance Auditing Engine",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(api_router)


@app.get("/health", tags=["Health"])
async def health_check():
    audit_service.semantic_engine.refresh_provider()
    prov_health = audit_service.semantic_engine.get_health_status()
    return {
        "status": "healthy",
        "service": settings.APP_NAME,
        "version": settings.APP_VERSION,
        "policies_loaded": len(policy_engine.list_policies()),
        "semantic_provider": prov_health["active_provider"],
        "provider_health": prov_health,
    }
