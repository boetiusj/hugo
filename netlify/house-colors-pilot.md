# House colors pilot

The form is at `/test-colors/` on the `test/house-colors` branch. Configure these Netlify environment variables for Functions on that branch deploy.

| Variable | Value |
| --- | --- |
| `HOUSE_COLORS_PILOT_ORIGIN` | Exact HTTPS origin of the branch deploy, with no trailing slash |
| `HOUSE_COLORS_WORKER_SECRET` | A random secret for invoking the background worker |
| `OPENAI_API_KEY` | OpenAI project key with access to the GPT Image 1.5 image edit endpoint |
| `RESEND_API_KEY` | Resend key authorized to send from the configured sender |
| `HOUSE_COLORS_FROM` | Verified Resend sender address, optionally with a display name |

Hugo serves the form and Netlify runs the functions. The submit function stores the original photo and the selected rotation, lead, and Traditional palette in the `house-colors-pilot` Blob store before invoking the worker. Use the submitted job UUID to find `job.json`, the sketch, the rendering, and the PDF under one prefix. The job record includes the failed stage when a worker attempt fails and the Resend message ID when Resend accepts the PDF. The pilot sends the PDF to `admin@crestwoodpainting.com` for review.

A plain Hugo build serves the page and its photo editor. Testing the live job and delivery requires the Netlify branch deploy and the configured service keys.
