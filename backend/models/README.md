# Models used by the server

Both run on the server itself. No recording is sent anywhere.

| File | What it does | From | Licence |
|---|---|---|---|
| `voice-alone.onnx` | Takes out what is not a voice (`utils/voiceAlone.js`) | DeepFilterNet3, by Hendrik Schröter and contributors; ONNX export by soniqo (`soniqo/DeepFilterNet3-ONNX` on Hugging Face) | MIT |
| `voice-heard.onnx` | Says when somebody is speaking (`utils/voiceAlone.js`) | Silero VAD v5, by Silero Team; as packed in `@ricky0123/vad-web` 0.0.31 | MIT |
