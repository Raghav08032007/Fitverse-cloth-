# FitVerse API for Render (or any Docker host). Build: docker build -t fitverse-api api
FROM python:3.11-slim

# ORT_THREADS=1: one core per photo job, the rest stay free for page requests (Phase 10 load test)
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 \
    U2NET_HOME=/app/rembg-models FLASK_ENV=production PORT=10000 \
    ORT_THREADS=1

# libgl1 + libglib2.0-0: OpenCV needs them even without a screen.
# libegl1 + libgles2: MediaPipe's pose, face and hair models load them at start (found in the
# Phase 10 container test: without them every body scan failed with "libEGL.so.1 not found").
RUN apt-get update && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 libegl1 libgles2 curl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt .
RUN pip install -r requirements.txt && pip install --upgrade setuptools   # the base image's old setuptools has known issues

# Models are baked into the image, so nothing downloads while a shopper waits.
RUN mkdir -p models/fashion-clip models/sam2.1-hiera-tiny/onnx \
 && curl -fsSL -o models/pose_landmarker_heavy.task https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_heavy/float16/latest/pose_landmarker_heavy.task \
 && curl -fsSL -o models/face_landmarker.task https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/latest/face_landmarker.task \
 && curl -fsSL -o models/selfie_multiclass_256x256.tflite https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite \
 && curl -fsSL -o models/fashion-clip/model.onnx https://huggingface.co/patrickjohncyh/fashion-clip/resolve/main/onnx/model.onnx \
 && curl -fsSL -o models/fashion-clip/tokenizer.json https://huggingface.co/patrickjohncyh/fashion-clip/resolve/main/onnx/tokenizer.json \
 && curl -fsSL -o models/sam2.1-hiera-tiny/onnx/vision_encoder.onnx https://huggingface.co/onnx-community/sam2.1-hiera-tiny-ONNX/resolve/main/onnx/vision_encoder.onnx \
 && curl -fsSL -o models/sam2.1-hiera-tiny/onnx/vision_encoder.onnx_data https://huggingface.co/onnx-community/sam2.1-hiera-tiny-ONNX/resolve/main/onnx/vision_encoder.onnx_data \
 && curl -fsSL -o models/sam2.1-hiera-tiny/onnx/prompt_encoder_mask_decoder.onnx https://huggingface.co/onnx-community/sam2.1-hiera-tiny-ONNX/resolve/main/onnx/prompt_encoder_mask_decoder.onnx \
 && curl -fsSL -o models/sam2.1-hiera-tiny/onnx/prompt_encoder_mask_decoder.onnx_data https://huggingface.co/onnx-community/sam2.1-hiera-tiny-ONNX/resolve/main/onnx/prompt_encoder_mask_decoder.onnx_data \
 && python -c "from rembg import new_session; [new_session(m) for m in ('u2net', 'isnet-general-use', 'birefnet-general-lite')]"

COPY alembic.ini wsgi.py gunicorn.conf.py manage.py ./
COPY migrations ./migrations
COPY fitverse_api ./fitverse_api
# the wardrobe tagger's label phrases, computed once here instead of on the first upload
RUN python -c "from fitverse_api import wardrobe_tagger as t; print(t.warm_text_cache(), 'label sets cached')"

# The server runs as a normal user (uid 10001). The entrypoint starts as root only to hand
# Render's persistent disk (/app/media) to that user, then drops root before starting gunicorn.
RUN useradd --create-home --uid 10001 fitverse && mkdir -p media && chown -R fitverse /app
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN sed -i 's/\r$//' /usr/local/bin/docker-entrypoint.sh && chmod 755 /usr/local/bin/docker-entrypoint.sh
ENTRYPOINT ["docker-entrypoint.sh"]

EXPOSE 10000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s CMD curl -fsS http://127.0.0.1:${PORT}/api/v1/health || exit 1
CMD ["gunicorn", "-c", "gunicorn.conf.py", "wsgi:app"]
