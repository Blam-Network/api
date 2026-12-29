import {
  BadRequestException,
  Controller,
  Get,
  Header,
  Inject,
  NotFoundException,
  Param,
  Res,
  StreamableFile,
} from '@nestjs/common';
import { createReadStream, existsSync } from 'fs';
import { basename, join } from 'path';
import { ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { stat } from 'fs/promises';
import { Response } from 'express';
import ILogger, { ILoggerSymbol } from 'src/ILogger';
import { TITLE_STORAGE_FOLDER } from '../../constants';
import { Halo3PopulationService } from '../halo3/population.service';
import { HaloReachPopulationService } from '../haloreach/population.service';
import { TitleID } from 'src/xbox/titles';
import { ParseHexPipe } from 'src/middleware/ParseHexPipe';
import { Halo2StorageService } from '../halo2/storage.service';
import { resolveWithin } from 'src/utils/safe-path';
import { HALO2_TITLE_ID_HEX } from '../halo2/constants';

const STORAGE_PATH_SEGMENT_REGEX = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/;

@ApiTags('Title Storage')
@Controller('/storage/title')
export class TitleStorageController {
  constructor(
    @Inject(ILoggerSymbol) private readonly logger: ILogger,
    private readonly halo3PopulationService: Halo3PopulationService,
    private readonly reachPopulationService: HaloReachPopulationService,
    private readonly halo2StorageService: Halo2StorageService,
  ) {}

  @ApiOperation({
    summary: 'Halo Title Population',
    description: "Returns a BLF file containing Matchmaking Hopper Statistics for the provided Halo title ID.",
  })
  @ApiTags('Halo: Reach')
  @ApiParam({ name: 'title_id', example: TitleID.HALOREACH.toString(16).toLowerCase(), type: 'string' })
  @ApiParam({ name: 'tracked', example: "tracked" })
  @ApiParam({ name: 'build_number', example: "12065" })
  @ApiParam({ name: 'hopper_directory', example: "default_hoppers" })
  @Get('/:title_id/:tracked/:build_number/:hopper_directory/dynamic_pres_hopper_statistics.bin')
  async getHaloTitlePopulation(
    @Param('title_id', ParseHexPipe) titleId: number,
  ) {
    if (titleId === TitleID.HALOREACH) {
      const blfFile = await this.reachPopulationService.getHopperStatistics();
      return new StreamableFile(blfFile, { disposition: "filename=dynamic_pres_hopper_statistics.bin" });
    }

    throw new BadRequestException('Unsupported Title')
  }

  @ApiOperation({
    summary: 'Halo 3 Population',
    description: "Returns a BLF file containing Matchmaking Hopper Statistics for Halo 3.",
  })
  @ApiTags('Halo 3')
  @ApiParam({ name: 'tracked', example: "tracked" })
  @ApiParam({ name: 'build_number', example: "12070" })
  @ApiParam({ name: 'hopper_directory', example: "default_hoppers" })
  @Get('/:tracked/:build_number/:hopper_directory/dynamic_hopper_statistics.bin')
  async getHalo3Population() {
    const blfFile = await this.halo3PopulationService.getHopperStatistics();
    return new StreamableFile(blfFile, { disposition: "filename=dynamic_hopper_statistics.bin" });
  }

  @ApiOperation({
    summary: 'Halo 3 Nightmap',
    description: "Returns the world map population image shown on Halo 3's Matchmaking menu.",
  })
  @ApiTags('Halo 3')
  @Header('Content-Type', 'image/jpg')
  @Get('/tracked/:build_number/:hopper_directory/dynamic_matchmaking_nightmap.jpg')
  async getHalo3Nightmap() {
    const nightmap = await this.halo3PopulationService.getNightmap();
    return new StreamableFile(nightmap, { disposition: "filename=dynamic_matchmaking_nightmap.jpg" });
  }

  @ApiOperation({
    summary: 'Halo 3 Nightmap (Pre-Release)',
    description: "Returns the world map population image shown on Halo 3's Matchmaking menu.",
  })
  @ApiTags('Halo 3')
  @Header('Content-Type', 'image/jpg')
  @Get('/tracked/:build_number/matchmaking_nightmap.jpg')
  async getHalo3PreReleaseNightmap() {
    const nightmap = await this.halo3PopulationService.getNightmap();
    return new StreamableFile(nightmap, { disposition: "filename=matchmaking_nightmap.jpg" });
  }

  @ApiOperation({
    summary: 'Halo 2 Title Storage',
    description: "Halo 2 reads its title storage from Xbox Live storage rather than from this server, so this route is for whatever serves that storage. \
      The banned player and banned machine lists ('multiplayer_banned_player_list000.dat' to '127', 'multiplayer_banned_machine_list000.dat' to '031') are built from the database. \
      Any other file is served from the static title storage folder.",
  })
  @ApiTags('Halo 2')
  @ApiParam({ name: 'folder', example: '9809', description: "The build number, or 'test' for pre-release builds." })
  @ApiParam({ name: 'filename', example: 'multiplayer_banned_player_list000.dat' })
  @Get(`/${HALO2_TITLE_ID_HEX}/:folder/:filename`)
  async getHalo2TitleFile(
    @Param('folder') folder: string,
    @Param('filename') filename: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (!STORAGE_PATH_SEGMENT_REGEX.test(folder) || !STORAGE_PATH_SEGMENT_REGEX.test(filename)) {
      throw new NotFoundException();
    }

    const bannedList = await this.halo2StorageService.getBannedListFile(filename);
    if (bannedList) {
      res.set('Cache-Control', 'no-cache');
      return new StreamableFile(bannedList, { disposition: `filename=${filename}`, length: bannedList.byteLength });
    }

    return this.getStaticFile([HALO2_TITLE_ID_HEX, folder, filename], res);
  }

  @ApiOperation({
    summary: 'Static Title Storage',
    description: "Used to download static title storage files. These are mostly BLF files containing matchmaking playlist configuration, network configuration, MOTDs etc. \
      This endpoint is used for anything not dynamic.",
    externalDocs: {
      description: "Blam-Title-Storage (GitHub)",
      url: 'https://github.com/Blam-Network/Blam-Title-Storage'
    },
    parameters: [
      {
        name: 'path',
        example: '/tracked/12070/default_hoppers/en/motd_popup_image.jpg',
        in: 'path'
      }
    ]
  })
  @ApiParam({
    name: 'path',
    example: '/tracked/12070/default_hoppers/en/motd_popup_image.jpg',
    style: 'simple',
    allowReserved: true,
  })
  @Get('/*path')
  @ApiTags('Halo 3')
  @ApiTags('Halo 3: ODST')
  @ApiTags('Halo: Reach')
  async getStaticFile(
    @Param('path') path: string | string[],
    @Res({ passthrough: true }) res: Response,
  ) {
    const filePath = resolveWithin(join(process.cwd(), TITLE_STORAGE_FOLDER), [path].flat());
    if (!filePath || !existsSync(filePath)) throw new NotFoundException();

    const fileName = basename(filePath);

    const stats = await stat(filePath);

    if (!stats.isFile()) throw new NotFoundException();

    res.set('Content-Length', stats.size.toString());
    res.set('Cache-Control', 'no-cache');

    return new StreamableFile(createReadStream(filePath), {disposition: `filename=${fileName}`});
  }
}
