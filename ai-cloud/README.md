# Realistic try-on on a cloud GPU (Modal)

The photo-realistic try-on picture takes about a minute on the laptop's RTX 3050. On a rented
cloud GPU it takes a few seconds. This folder holds the try-on service used in both places:

| File | What it is |
|---|---|
| `fashn_service.py` | The try-on service: FASHN VTON v1.5 (Apache-2.0), kurta-over-trousers step. The laptop runs it directly (`C:\fitverse-ai\start-fashn.bat`). |
| `old_clothes.py` | Old clothes away (`POST /clean`): clears the shopper's own clothes peeking out around the new garment in the Live view, fills them in with LaMa (big-lama, Apache-2.0, in `lama/big-lama.pt`), and gives arms and neck skin back. On the GPU about 3 s; while the GPU makes a try-on picture it runs on the processor (about 10 s). |
| `eval_old_clothes.py` | Scores Old clothes away from `web/e2e/old-clothes-eval.spec.ts`'s pictures. |
| `worn_garment.py` | Garment from a model photo (`POST /garment`): a store picture of someone wearing the garment becomes the top or dress alone (the clothes parser picks it out; LaMa fills where hair or hands covered it). The API asks for it when a garment picture shows a person; about 2 s. |
| `eval_store_garments.py` | Scores the Store garments test from `web/e2e/store-garments-eval.spec.ts`'s pictures. |
| `schp_parser/` | FitVerse's body-part finder for FASHN (SCHP, MIT). It replaces FASHN's own parser, whose weights are non-commercial. |
| `fashn_modal.py` | The same service on Modal: a small front door without a GPU, and the GPU worker. |
| `.venv/` | The `modal` client (Apache-2.0), for deploying from this laptop. |

## Costs and limits

- Billed per second while a GPU runs. It starts for a picture and stops `FITVERSE_SCALEDOWN`
  seconds (default 120) after the last one. With no shoppers, it costs nothing.
- At most `FITVERSE_MAX_GPUS` GPUs (default 3) run at once. That caps the worst-case hour at
  3 × the GPU's hourly price.
- The front door (no GPU) answers only calls carrying the key, so strangers can't start a GPU.
- Set a spending limit in the Modal dashboard as well.

## One-time setup (the owner)

1. Create an account at modal.com.
2. In the Modal dashboard, set a workspace spending limit (Settings, Usage and billing).
3. On this laptop, in a terminal:

   ```
   F:\viga\ai-cloud\.venv\Scripts\modal token new
   ```

   A browser opens. Approve it. The login is saved in your user folder (`.modal.toml`), not in
   the project. Never paste it anywhere.

## Deploy (after setup)

```
cd F:\viga\ai-cloud
.venv\Scripts\modal secret create fitverse-tryon TRYON_TOKEN=<the key in F:\viga\.env>
.venv\Scripts\modal deploy fashn_modal.py
```

Then in `F:\viga\.env`, set:

- `TRYON_URL` to the address the deploy prints (`https://<workspace>--fitverse-tryon.modal.run`);
- `TRYON_TOKEN` to the same key.

Restart the API afterwards. To go back to the laptop GPU, set `TRYON_URL=http://127.0.0.1:5201`
and leave `TRYON_TOKEN` empty.

Measure a GPU type with stock test photos (never a shopper's):

```
.venv\Scripts\modal run fashn_modal.py::bench --gpu L40S --person ..\web\e2e\fixtures\person-front.jpg --garment ..\web\e2e\fixtures\garment-shirt.jpg
```

## Privacy

Photos are held in memory only: the front door keeps a finished picture for 10 minutes so the API
can collect it, then forgets it. Nothing is written to disk or to Modal storage. Modal runs in the
United States, and the privacy policy (`docs/legal/privacy-policy.md`, section 4) says so.
