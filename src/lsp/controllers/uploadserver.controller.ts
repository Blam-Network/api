import {
  Controller,
  Inject,
  Post,
  Res,
  UploadedFile,
  UseInterceptors,
  HttpCode,
  UploadedFiles,
  BadRequestException,
  Get,
  Param,
  NotFoundException,
  NotImplementedException,
  StreamableFile,
} from '@nestjs/common';
import { ApiBody, ApiConsumes, ApiHeader, ApiOperation, ApiParam, ApiQuery, ApiTags } from '@nestjs/swagger';
import { FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import { Response } from 'express';
import ILogger, { ILoggerSymbol } from 'src/ILogger';
import { Halo3UploadService } from '../halo3/upload.service';
import { CompressionService } from '../services/compression.service';
import { UploadService } from '../services/upload.service';
import { TITLE_STORAGE_FOLDER } from 'src/constants';
import { basename, join } from 'path';
import { createReadStream, existsSync } from 'fs';
import { stat } from 'fs/promises';
import { DatamineUploadService } from '../services/datamineupload.service';
import { HaloReachUploadService } from '../haloreach/upload.service';
import { Halo2UploadService } from '../halo2/upload.service';
import { isHalo2UploadMime } from '../halo2/constants';
import { resolveWithin } from 'src/utils/safe-path';

const HALO_UPLOAD_SUCCESS_RESPONSE = 'DONE';

/**
 * Halo 2's HTTP client does not parse headers: it finds "Content-Length: ", reads the number, and
 * takes the body from four bytes past the end of that line. So Content-Length has to be the last
 * header, the body has to be exactly "DONE", and the whole response has to fit in 512 bytes, or the
 * game counts the upload as failed and sends it again. Express and Node add headers after
 * Content-Length (ETag, Date, Connection), so this response is written out by hand.
 */
function sendHalo2UploadSuccess(res: Response) {
  for (const name of res.getHeaderNames()) {
    res.removeHeader(name);
  }
  res.sendDate = false;
  res.statusCode = 200;
  // Node appends its own Connection header after ours unless one is already set.
  res.setHeader('Connection', 'close');
  res.setHeader('Content-Type', 'text/plain');
  res.setHeader('Content-Length', Buffer.byteLength(HALO_UPLOAD_SUCCESS_RESPONSE));
  res.end(HALO_UPLOAD_SUCCESS_RESPONSE);
}

function sendUploadSuccess(res: Response, uploads: Express.Multer.File[]) {
  if (uploads.some((upload) => isHalo2UploadMime(upload.mimetype))) {
    sendHalo2UploadSuccess(res);
  } else {
    res.status(200).send(HALO_UPLOAD_SUCCESS_RESPONSE);
  }
}

@ApiTags('Upload Server')
@Controller('/upload_server')
export class UploadServerController {
  constructor(
    @Inject(ILoggerSymbol) private readonly logger: ILogger,
    private readonly uploadService: UploadService,
    private readonly halo3UploadService: Halo3UploadService,
    private readonly haloReachUploadService: HaloReachUploadService,
    private readonly halo2UploadService: Halo2UploadService,
    private readonly compressionService: CompressionService,
    private readonly datamineUploadService: DatamineUploadService,
  ) { }

  @ApiOperation({
    summary: 'Upload File',
    description: "Use to upload typically a single file to the LSP. These are usually BLF files and include a mime-type describing their contents, like 'x-halo3-multi'.",
    responses: {
      '200': {
        content: {
          'text/plain': {
            schema: {
              type: 'string',
              example: HALO_UPLOAD_SUCCESS_RESPONSE,
            },
          },
        },
        description: 'File uploaded successfully',
      },
    },
  })
  @ApiTags('Halo 2')
  @ApiTags('Halo 3')
  @ApiTags('Halo 3: ODST')
  @ApiTags('Halo: Reach')
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        upload: {
          type: 'string',
          format: 'binary',
        },
      },
    },
  })
  @HttpCode(200)
  @Post('/stats.ashx')
  @UseInterceptors(FileInterceptor('upload'))
  async uploadStats(
    @UploadedFile() upload: Express.Multer.File | undefined,
    @Res() res: Response,
  ): Promise<void> {
    if (!upload) throw new BadRequestException();

    this.uploadService.handleDebug(upload);

    // This endpoint wants a swift response,
    // so we don't await this and respond while processing the uploaded data.
    Promise.allSettled([
      this.uploadService.storeUploadedFile(upload),

      // TITLES:
      this.halo2UploadService.handleUpload(upload),
      this.halo3UploadService.handleUpload(upload),
      this.haloReachUploadService.handleUpload(upload),
      this.datamineUploadService.handleUpload(upload),
    ]);

    sendUploadSuccess(res, [upload]);
  }

  @ApiOperation({
    summary: 'Upload Files',
    description: "Use to upload typically multiple crash files, these may have mime types like 'x-halo3-upload'.",
    responses: {
      '200': {
        content: {
          'text/plain': {
            schema: {
              type: 'string',
              example: HALO_UPLOAD_SUCCESS_RESPONSE,
            },
          },
        },
        description: 'Files uploaded successfully',
      },
    },
  })
  @ApiTags('Halo 2')
  @ApiTags('Halo 3')
  @ApiTags('Halo 3: ODST')
  @ApiTags('Halo: Reach')
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        upload: {
          type: 'array',
          items: {
            type: 'string',
            format: 'binary',
          }
        },
      },
    },
  })
  @HttpCode(200)
  @Post('/upload.ashx')
  @UseInterceptors(FilesInterceptor('upload'))
  async uploadDump(
    @UploadedFiles() uploads: Express.Multer.File[] | undefined,
    @Res() res: Response,
  ): Promise<void> {
    // sometimes this endpoint is just used to post headers.
    if (!uploads || uploads.length === 0) {
      sendUploadSuccess(res, []);
      return;
    }

    // This endpoint wants a swift response,
    // so we don't await this and respond while processing the uploaded data.
    Promise.allSettled(uploads.map((upload) =>
      Promise.allSettled([
        this.uploadService.handleDebug(upload),
        this.uploadService.storeUploadedFile(upload),

        // TITLES:
        this.halo2UploadService.handleUpload(upload),
        this.halo3UploadService.handleUpload(upload),
        this.haloReachUploadService.handleUpload(upload),
        this.datamineUploadService.handleUpload(upload),
      ])
    ));

    sendUploadSuccess(res, uploads);
  }

  @ApiOperation({
    summary: 'Static Title Storage',
    description: "Used in early Halo 3 builds (pimps and prior) for title storage.",
    externalDocs: {
      description: "Blam-Title-Storage (GitHub)",
      url: 'https://github.com/Blam-Network/Blam-Title-Storage'
    },
    parameters: [
      {
        name: 'path',
        example: '/network_configuration_062.bin',
        in: 'path'
      }
    ]
  })
  @ApiParam({
    name: 'path',
    example: '/network_configuration_062.bin',
    style: 'simple',
    allowReserved: true,
  })
  @Get('/storage/default/*path')
  @ApiTags('Halo 3')
  async getStaticFile(
    @Param('path') path: string | string[],
    @Res({ passthrough: true }) res: Response,
  ) {
    const filePath = resolveWithin(join(process.cwd(), TITLE_STORAGE_FOLDER, 'tracked', '06481', 'default'), [path].flat());
    if (!filePath || !existsSync(filePath)) throw new NotFoundException();

    const fileName = basename(filePath);

    const stats = await stat(filePath);

    if (!stats.isFile()) throw new NotFoundException();

    res.set('Content-Length', stats.size.toString());
    res.set('Cache-Control', 'no-cache');

    return new StreamableFile(createReadStream(filePath), {disposition: `filename=${fileName}`});
  }

  @ApiOperation({
    summary: 'New Shared File',
    description: "Starts a shared file upload. Shared files are an early version of the File Share, seen in the September 2006 Halo 3 playtest build (05241.06.09.21.1534.first_playtest), which can upload files but not download them. \
      The game uploads its saved film after a multiplayer game, or any file queued from the console. \
      It expects the server's name for the file as plain text, and renames its own copy to '<name>.uploading', which has to fit in 42 characters.",
    deprecated: true, // Deprecated to denote not implemented.
    responses: {
      '501': { description: 'Not implemented' },
    },
  })
  @ApiTags('File Share')
  @ApiTags('Halo 3')
  @Get('/sharedfiles/newupload.ashx')
  async newSharedFile() {
    throw new NotImplementedException();
  }

  @ApiOperation({
    summary: 'Get Shared File Upload Progress',
    description: "Asks how much of a shared file the server already has, so that an interrupted upload can be resumed. The game calls this after a failed upload, before it tries again. \
      It expects the number of bytes received so far as plain text.",
    deprecated: true, // Deprecated to denote not implemented.
    responses: {
      '501': { description: 'Not implemented' },
    },
  })
  @ApiTags('File Share')
  @ApiTags('Halo 3')
  @ApiQuery({ name: 'filename', type: 'string', description: "The name returned by 'newupload.ashx'." })
  @Get('/sharedfiles/getuploadprogress.ashx')
  async getSharedFileUploadProgress() {
    throw new NotImplementedException();
  }

  @ApiOperation({
    summary: 'Upload Shared File',
    description: `Uploads a shared file, or the rest of one when resuming. The file is a compressed BLF file named '<name>.blf', with the mime type 'application/x-halo3sharedfile'. The game expects the response '${HALO_UPLOAD_SUCCESS_RESPONSE}'.`,
    deprecated: true, // Deprecated to denote not implemented.
    responses: {
      '501': { description: 'Not implemented' },
    },
  })
  @ApiTags('File Share')
  @ApiTags('Halo 3')
  @ApiConsumes('multipart/form-data')
  @ApiHeader({
    name: 'Start-Position',
    required: false,
    description: 'The offset in the file that the uploaded data starts from, in quotes. Left out when it is zero.',
    example: '"65536"',
  })
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        upload: {
          type: 'string',
          format: 'binary',
        },
      },
    },
  })
  @Post('/sharedfiles/upload.ashx')
  async uploadSharedFile() {
    throw new NotImplementedException();
  }
}
