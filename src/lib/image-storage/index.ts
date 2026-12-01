import { cloudinaryStorage } from './cloudinary';
import type { ImageStorage } from './types';

// One-line swap point, e.g. a Firebase Storage adapter after moving to Blaze.
export const imageStorage: ImageStorage = cloudinaryStorage;

export type { ImageStorage, UploadContext } from './types';
export { compressImage, ALLOWED_MIME } from './compress';
