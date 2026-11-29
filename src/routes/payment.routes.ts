import { Router } from 'express';
import { paymentController } from '../controllers/payment.controller';
import { authenticate } from '../middleware/auth.middleware';

const router = Router();

router.use(authenticate);

router.get('/my-payments', (req, res, next) => paymentController.getMyPayments(req, res, next));
router.post('/create-order', (req, res, next) => paymentController.createOrder(req, res, next));
router.post('/verify', (req, res, next) => paymentController.verifyPayment(req, res, next));
router.post('/checkout', (req, res, next) => paymentController.checkout(req, res, next));
router.post('/upipay/create-qr', (req, res, next) => paymentController.createUPIPayQR(req, res, next));
router.post('/upipay/verify', (req, res, next) => paymentController.verifyUPIPay(req, res, next));
router.get('/:appointmentId/status', (req, res, next) => paymentController.getStatus(req, res, next));

export default router;
