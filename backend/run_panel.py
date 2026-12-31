import os
import uvicorn

PORT = int(os.environ.get("PANEL_PORT", "8080"))
SCHEME = os.environ.get("PANEL_SCHEME", "http").strip().lower()
SSL_KEY = "/opt/farzad/ssl/panel.key"
SSL_CERT = "/opt/farzad/ssl/panel.crt"

if __name__ == "__main__":
    kwargs: dict = {
        "host": "0.0.0.0",
        "port": PORT,
        "http": "h11",
        "access_log": True,
        "timeout_keep_alive": 15,
    }
    if SCHEME == "https" and os.path.exists(SSL_KEY) and os.path.exists(SSL_CERT):
        kwargs["ssl_keyfile"] = SSL_KEY
        kwargs["ssl_certfile"] = SSL_CERT
        print(f"[Farzad] Starting panel on https://0.0.0.0:{PORT}/")
    else:
        print(f"[Farzad] Starting panel on http://0.0.0.0:{PORT}/")
    uvicorn.run("main:app", **kwargs)
