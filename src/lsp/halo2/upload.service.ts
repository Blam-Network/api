import { Inject, Injectable } from "@nestjs/common";
import ILogger, { ILoggerSymbol } from "src/ILogger";
import { Halo2CarnageReportService } from "./carnagereport.service";
import { HALO2_UPLOAD_MIME_TYPES, isHalo2UploadMime } from "./constants";

@Injectable()
export class Halo2UploadService {
    constructor(
        @Inject(ILoggerSymbol) private readonly logger: ILogger,
        private readonly halo2CarnageReportService: Halo2CarnageReportService,
    ) {}

    public handleUpload = async (
        upload: Express.Multer.File
    ) => {
        if (!isHalo2UploadMime(upload.mimetype))
            return;

        switch (upload.mimetype) {
            case HALO2_UPLOAD_MIME_TYPES.PCR:
                await this.halo2CarnageReportService.handleGameResultsUpload(upload)
                return;
            case HALO2_UPLOAD_MIME_TYPES.CAMPAIGN:
                await this.halo2CarnageReportService.handleCampaignUpload(upload)
                return;
            case HALO2_UPLOAD_MIME_TYPES.EVENT:
                await this.halo2CarnageReportService.handleWebEventUpload(upload)
                return;
            case HALO2_UPLOAD_MIME_TYPES.UPLOAD:
                // Crash archives, core dumps and data mine archives; the upload service keeps the file.
                return;
            default:
                this.logger.log(`[Upload] Received unsupported Halo 2 upload type ${upload.mimetype}. Skipping.`)
        }
    }
}
