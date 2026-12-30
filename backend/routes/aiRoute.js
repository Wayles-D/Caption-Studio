import { Router } from 'express';
import { relayAiRequest } from '../controllers/aiRelayController.js';
import { describe, describeStatus } from '../controllers/describeController.js';

const router = Router();

/**
 * @route   POST /api/ai/relay
 * @desc    Sends a Motion Studio AI request on to the person's own AI service
 *          when that service refuses requests from a web page (Stage 5).
 * @access  Public (rate limited; the key is used once and never stored)
 */
router.post('/relay', relayAiRequest);

/**
 * @route   GET /api/ai/describe    whether Describe it is set up, and how many are left today
 * @route   POST /api/ai/describe   a motion's plan from the person's own words, on BHYND's AI account
 * @access  Public (a daily limit for each address and for the whole app)
 */
router.get('/describe', describeStatus);
router.post('/describe', describe);

export default router;
