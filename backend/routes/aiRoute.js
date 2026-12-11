import { Router } from 'express';
import { relayAiRequest } from '../controllers/aiRelayController.js';

const router = Router();

/**
 * @route   POST /api/ai/relay
 * @desc    Sends a Motion Studio AI request on to the person's own AI service
 *          when that service refuses requests from a web page (Stage 5).
 * @access  Public (rate limited; the key is used once and never stored)
 */
router.post('/relay', relayAiRequest);

export default router;
