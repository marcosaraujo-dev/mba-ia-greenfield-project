import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import storageConfig from '../config/storage.config';
import {
  STORAGE_INTERNAL_CLIENT,
  STORAGE_PUBLIC_CLIENT,
} from './storage.constants';
import { StorageModule } from './storage.module';
import { StorageService } from './storage.service';

describe('StorageModule', () => {
  it('should compile and expose StorageService with two distinct clients', async () => {
    const module = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ load: [storageConfig], ignoreEnvFile: true }),
        StorageModule,
      ],
    })
      .overrideProvider(StorageService)
      .useValue({})
      .compile();

    expect(module.get(StorageService)).toBeDefined();
    expect(module.get(STORAGE_INTERNAL_CLIENT)).not.toBe(
      module.get(STORAGE_PUBLIC_CLIENT),
    );
    await module.close();
  });
});
