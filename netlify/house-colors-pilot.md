# House colors pilot

The form is at `/test-colors/` on the `test/house-colors` branch. Configure these Netlify environment variables for Functions on that branch deploy.

| Variable | Value |
| --- | --- |
| `HOUSE_COLORS_PILOT_ORIGIN` | Exact HTTPS origin of the branch deploy, with no trailing slash |
| `HOUSE_COLORS_WORKER_SECRET` | A random secret for invoking the background worker |
| `OPENAI_API_KEY` | OpenAI project key with access to GPT Image 2.6 Flare and GPT-5 mini |
| `RESEND_API_KEY` | Optional. Resend key authorized to send from the configured sender |
| `HOUSE_COLORS_FROM` | Optional. Verified Resend sender address, optionally with a display name |

Hugo serves the form and Netlify runs the functions. The submit function stores the original photo and the selected rotation, and lead in the `house-colors-pilot` Blob store before invoking the worker. The worker selects a Traditional palette from the 4:3 reference sketch and saves its paint assignments to the job record. Use the request ID from the form confirmation to find `job.json`, the sketch, the rendering, and the PDF under one prefix in Netlify Blobs. To check progress, open `/.netlify/functions/house-colors-submit?id=REQUEST_ID` on the branch URL. The response shows the status and any failed stage.

With email settings absent, a completed job shows `pdf_ready` and the PDF is available in Netlify Blobs. When both email settings are configured and the branch is redeployed, submit one fresh sample request to verify delivery. The worker sends the PDF only to `admin@crestwoodpainting.com` and records the Resend message ID. Earlier PDF-only jobs remain in Blobs.
