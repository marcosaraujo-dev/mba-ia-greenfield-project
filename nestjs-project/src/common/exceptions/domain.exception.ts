export abstract class DomainException extends Error {
  constructor(
    public readonly errorCode: string,
    public readonly httpStatus: number,
    message: string,
  ) {
    super(message);
    this.name = this.constructor.name;
  }
}

export class EmailAlreadyExistsException extends DomainException {
  constructor() {
    super('EMAIL_ALREADY_EXISTS', 409, 'Email is already registered');
  }
}

export class InvalidCredentialsException extends DomainException {
  constructor() {
    super('INVALID_CREDENTIALS', 401, 'Invalid email or password');
  }
}

export class EmailNotConfirmedException extends DomainException {
  constructor() {
    super('EMAIL_NOT_CONFIRMED', 403, 'Email address has not been confirmed');
  }
}

export class InvalidTokenException extends DomainException {
  constructor() {
    super('INVALID_TOKEN', 401, 'Token is invalid');
  }
}

export class TokenExpiredException extends DomainException {
  constructor() {
    super('TOKEN_EXPIRED', 401, 'Token has expired');
  }
}

export class TokenReuseDetectedException extends DomainException {
  constructor() {
    super(
      'TOKEN_REUSE_DETECTED',
      401,
      'Token reuse detected — all sessions revoked',
    );
  }
}

export class VideoNotFoundException extends DomainException {
  constructor() {
    super('VIDEO_NOT_FOUND', 404, 'Video not found');
  }
}

export class ChannelNotFoundException extends DomainException {
  constructor() {
    super('CHANNEL_NOT_FOUND', 404, 'Channel not found for the user');
  }
}

export class VideoFileTooLargeException extends DomainException {
  constructor() {
    super('VIDEO_FILE_TOO_LARGE', 413, 'Video file exceeds the maximum size');
  }
}

export class VideoInvalidPartNumberException extends DomainException {
  constructor() {
    super(
      'VIDEO_INVALID_PART_NUMBER',
      400,
      'Part number is greater than the total number of parts',
    );
  }
}

export class VideoUploadNotActiveException extends DomainException {
  constructor() {
    super('VIDEO_UPLOAD_NOT_ACTIVE', 409, 'Video upload is not active');
  }
}

export class VideoUploadIncompleteException extends DomainException {
  constructor() {
    super('VIDEO_UPLOAD_INCOMPLETE', 409, 'Video upload is incomplete');
  }
}

export class VideoSizeMismatchException extends DomainException {
  constructor() {
    super(
      'VIDEO_SIZE_MISMATCH',
      422,
      'Stored video size differs from the declared size',
    );
  }
}

export class VideoNotReadyException extends DomainException {
  constructor() {
    super('VIDEO_NOT_READY', 409, 'Video is not ready');
  }
}

export class VideoEnqueueFailedException extends DomainException {
  constructor() {
    super(
      'VIDEO_ENQUEUE_FAILED',
      503,
      'Video processing job could not be enqueued',
    );
  }
}

export class CategoryNotFoundException extends DomainException {
  constructor() {
    super('CATEGORY_NOT_FOUND', 400, 'Category not found');
  }
}

export class VideoCategoryRequiredException extends DomainException {
  constructor() {
    super(
      'VIDEO_CATEGORY_REQUIRED',
      422,
      'A category is required to publish a video',
    );
  }
}

export class VideoAlreadyPublishedException extends DomainException {
  constructor() {
    super('VIDEO_ALREADY_PUBLISHED', 409, 'Video is already published');
  }
}

export class VideoNotPublishedException extends DomainException {
  constructor() {
    super('VIDEO_NOT_PUBLISHED', 409, 'Video is not published');
  }
}

export class NicknameAlreadyTakenException extends DomainException {
  constructor() {
    super('NICKNAME_ALREADY_TAKEN', 409, 'Nickname is already taken');
  }
}
