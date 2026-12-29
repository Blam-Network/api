import { ConsoleLogger, MiddlewareConsumer, Module, NestModule, RequestMethod } from '@nestjs/common';
import { UploadServerController } from 'src/lsp/controllers/uploadserver.controller';
import { Halo3UploadService } from './halo3/upload.service';
import { AppLoggerMiddleware } from 'src/middleware/AppLoggerMiddleware';
import { Halo3CarnageReportService } from './halo3/carnagereport.service';
import { CompressionService } from './services/compression.service';
import { UploadService } from './services/upload.service';
import { DiscordWebhookService } from './services/discordwebhook.service';
import { DatabaseModule } from 'src/db/database.module';
import { ILoggerSymbol } from 'src/ILogger';
import { ShutdownObserver } from 'src/ShutdownObserver';
import { TitleStorageController } from './controllers/titlestorage.controller';
import { UserStorageController } from './controllers/userstorage.controller';
import { Halo3UserService } from './halo3/user.service';
import { HaloReachUserService } from './haloreach/user.service';
import { MachineStorageController } from './controllers/machinestorage.controller';
import { Halo3MachineService } from './halo3/machine.service';
import { HaloReachMachineService } from './haloreach/machine.service';
import { GameApiController } from './controllers/gameapi.controller';
import { Halo3PopulationService } from './halo3/population.service';
import { Halo3FileShareService } from './halo3/fileshare.service';
import { GameApiOmahaController } from './controllers/gameapi_omaha.controller';
import { ReachPresenceApiController } from './controllers/reachpresenceapi.controller';
import { HaloReachWhitelistService } from './haloreach/whitelist.service';
import { HTTP1_0Middleware } from 'src/middleware/HTTP1_0Middleware';
import { HaloReachFileShareService } from './haloreach/fileshare.service';
import { HaloReachRewardsService } from './haloreach/rewards.service';
import { HaloReachChallengeService } from './haloreach/challenge.service';
import { DatamineUploadService } from './services/datamineupload.service';
import { loggerWithPrefix } from 'src/utils/logger'
import { HaloReachUploadService } from './haloreach/upload.service';
import { HaloReachCarnageReportService } from './haloreach/carnagereport.service';
import { HaloReachPopulationService } from './haloreach/population.service';
import { HaloReachSpartanRenderService } from './haloreach/spartan-render.service';
import { Halo2UploadService } from './halo2/upload.service';
import { Halo2CarnageReportService } from './halo2/carnagereport.service';
import { Halo2StorageService } from './halo2/storage.service';
import { HALO2_TITLE_ID_HEX } from './halo2/constants';

/**
 * The games only speak HTTP/1.0, so everything else is turned away, except the Halo 2 storage files:
 * Halo 2 reads those through Xbox Live storage, and the server standing in for it fetches them here.
 */
export function configureLSPMiddleware(consumer: MiddlewareConsumer): void {
    consumer
        .apply(HTTP1_0Middleware)
        .exclude(
            { path: `/storage/title/${HALO2_TITLE_ID_HEX}/*path`, method: RequestMethod.GET },
            { path: `/storage/user/${HALO2_TITLE_ID_HEX}/*path`, method: RequestMethod.GET },
        )
        .forRoutes('*');
    consumer
        .apply(AppLoggerMiddleware)
        .exclude(
            // This one is noisy.
            { path: '/ReachPresenceApi/heartbeat.ashx', method: RequestMethod.POST }
        )
        .forRoutes('*');
}

@Module({
    imports: [
        {
            global: true,
            module: DatabaseModule,
        },
    ],
    controllers: [
        TitleStorageController,
        UploadServerController,
        UserStorageController,
        MachineStorageController,
        GameApiController,
        GameApiOmahaController,
        ReachPresenceApiController,
    ],
    providers: [
        UploadService,
        Halo2UploadService,
        Halo2CarnageReportService,
        Halo2StorageService,
        Halo3UploadService,
        HaloReachUploadService,
        Halo3CarnageReportService,
        HaloReachCarnageReportService,
        HaloReachPopulationService,
        Halo3UserService,
        HaloReachUserService,
        Halo3MachineService,
        HaloReachMachineService,
        Halo3PopulationService,
        Halo3FileShareService,
        HaloReachFileShareService,
        HaloReachWhitelistService,
        HaloReachRewardsService,
        HaloReachChallengeService,
        HaloReachSpartanRenderService,
        DatamineUploadService,
        CompressionService,
        DiscordWebhookService,
        loggerWithPrefix('LSP'),
        ShutdownObserver,
    ],
})
export class LSPModule implements NestModule {
    configure(consumer: MiddlewareConsumer): void {
        configureLSPMiddleware(consumer);
    }
}
