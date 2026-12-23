import {
  CategoryNotFoundException,
  NicknameAlreadyTakenException,
  VideoAlreadyPublishedException,
  VideoCategoryRequiredException,
  VideoNotPublishedException,
} from './domain.exception';

describe('Phase 04 domain exceptions', () => {
  it.each([
    [new CategoryNotFoundException(), 'CATEGORY_NOT_FOUND', 400],
    [new VideoCategoryRequiredException(), 'VIDEO_CATEGORY_REQUIRED', 422],
    [new VideoAlreadyPublishedException(), 'VIDEO_ALREADY_PUBLISHED', 409],
    [new VideoNotPublishedException(), 'VIDEO_NOT_PUBLISHED', 409],
    [new NicknameAlreadyTakenException(), 'NICKNAME_ALREADY_TAKEN', 409],
  ])('%p carries its catalog errorCode and status', (error, code, status) => {
    expect(error.errorCode).toBe(code);
    expect(error.httpStatus).toBe(status);
    expect(error.message.length).toBeGreaterThan(0);
  });
});
