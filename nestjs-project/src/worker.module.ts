import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RefreshToken } from './auth/entities/refresh-token.entity';
import { VerificationToken } from './auth/entities/verification-token.entity';
import { Category } from './categories/entities/category.entity';
import { Channel } from './channels/entities/channel.entity';
import { User } from './users/entities/user.entity';
import { AppConfigModule } from './config/app-config.module';
import { DatabaseModule } from './database/database.module';
import { MediaModule } from './media/media.module';
import { QueueModule } from './queue/queue.module';
import { StorageModule } from './storage/storage.module';
import { Video } from './videos/entities/video.entity';
import { VideoProcessor } from './videos/video.processor';

/** Raiz do processo `worker`: consome a fila; não expõe HTTP. */
@Module({
  imports: [
    AppConfigModule,
    DatabaseModule,
    // o grafo de relações de Video exige todas as entidades no metadata
    TypeOrmModule.forFeature([
      User,
      Channel,
      RefreshToken,
      VerificationToken,
      Video,
      Category,
    ]),
    QueueModule,
    StorageModule,
    MediaModule,
  ],
  providers: [VideoProcessor],
})
export class WorkerModule {}
