import { Router } from 'express';
import { serveFreeSound } from '../controllers/freeSoundController.js';

const router = Router();

/**
 * @route   GET /api/sounds/file?url=
 * @desc    One sound file from the free library (V2.9.56), for the page to play or place
 * @access  Public (rate limited; the library's own file hosts only)
 */
router.get('/file', (req, res, next) => serveFreeSound(req, res, next));

export default router;
