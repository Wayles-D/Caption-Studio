import { Router } from 'express';
import { serveFreeSound, searchFreeSound } from '../controllers/freeSoundController.js';
import { chooseSounds } from '../controllers/soundChoiceController.js';

const router = Router();

/**
 * @route   GET /api/sounds/search?q=
 * @desc    Searches the free library with the server's key (V2.9.56)
 * @access  Public (rate limited, answers kept for a day)
 */
router.get('/search', (req, res, next) => searchFreeSound(req, res, next));

/**
 * @route   GET /api/sounds/file?url=
 * @desc    One sound file from the free library (V2.9.56), for the page to play or place
 * @access  Public (rate limited; the library's own file hosts only)
 */
router.get('/file', (req, res, next) => serveFreeSound(req, res, next));

/**
 * @route   POST /api/sounds/choose
 * @desc    Automatic sounds from the free library, alone or with BHYND's (V2.9.57)
 * @access  Public (rate limited)
 */
router.post('/choose', (req, res, next) => chooseSounds(req, res, next));

export default router;
