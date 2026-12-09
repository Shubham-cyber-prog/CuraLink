import { z } from 'zod';

export const createReviewSchema = z.object({
  doctorId: z.string().min(1, 'Doctor ID is required'),
  appointmentId: z.string().optional(),
  consultationId: z.string().optional(),
  rating: z.number().int().min(1, 'Rating must be at least 1 star').max(5, 'Rating cannot exceed 5 stars'),
  comment: z
    .string()
    .trim()
    .max(1000, 'Comment too long')
    .optional()
    .transform((val) => (val && val.length >= 2 ? val : 'Great consultation experience.')),
});

export type CreateReviewInput = z.infer<typeof createReviewSchema>;
