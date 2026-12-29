import {
  Controller,
  Get,
  Inject,
  NotFoundException,
  Param,
  Res,
  StreamableFile,
} from '@nestjs/common';
import ILogger, { ILoggerSymbol } from '../../ILogger';
import { ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { Halo3UserService } from '../halo3/user.service';
import { EXAMPLE_XUID } from '../../constants';
import { HaloReachUserService } from '../haloreach/user.service';
import { ParseXUIDPipe } from 'src/xbox/parse-xuid.pipe';
import { Halo2StorageService } from '../halo2/storage.service';
import { HALO2_TITLE_ID_HEX } from '../halo2/constants';

@ApiTags('User Storage')
@Controller('/storage/user')
export class UserStorageController {
  constructor(
    @Inject(ILoggerSymbol) private readonly logger: ILogger,
    private readonly halo3UserService: Halo3UserService,
    private readonly haloReachUserService: HaloReachUserService,
    private readonly halo2StorageService: Halo2StorageService,
  ) {}

  @ApiOperation({
    summary: 'Halo 2 Bungie.net User File',
    description: "Returns a player's bungienet_user.dat, which tells Halo 2 their Bungie.net role. Halo 2 reads it from Xbox Live user storage rather than from this server, so this route is for whatever serves that storage. \
      Players without a role get a 404: the game treats a missing file as no role.",
  })
  @ApiTags('Halo 2')
  @Get(`/${HALO2_TITLE_ID_HEX}/:xuid/bungienet_user.dat`)
  @ApiParam({ name: 'xuid', example: EXAMPLE_XUID })
  async getHalo2BungienetUser(
    @Param('xuid', ParseXUIDPipe) xuid: BigInt,
  ) {
    const file = await this.halo2StorageService.getBungienetUserFile(xuid);
    if (!file) throw new NotFoundException();

    return new StreamableFile(file, { disposition: "filename=bungienet_user.dat", length: file.byteLength });
  }

  @ApiOperation({
    summary: 'Halo Reach User File',
    description: "Used to retrieve a Halo Reach user.bin BLF file. Typically required for gameplay.",
  })
  @ApiTags('Halo: Reach')
  @Get('/:titleId/:unk1/:unk2/:unk3/:xuid/user.bin')
  @ApiParam({ name: 'xuid', example: EXAMPLE_XUID })
  async getOmahaUser(
    @Param('xuid', ParseXUIDPipe) xuid: BigInt,
  ) {
    const blfFile = await this.haloReachUserService.getUserFile(xuid);

    return new StreamableFile(blfFile, { disposition: "filename=user.bin" });
  }

  @ApiOperation({
    summary: 'Halo Reach Recent Players',
    description: "Used to retrieve a Halo Reach recent_players.bin BLF file. Typically required for gameplay. We're not really sure what this data does yet.",
  })
  @ApiTags('Halo: Reach')
  @Get('/:titleId/:unk1/:unk2/:unk3/:xuid/recent_players.bin')
  @ApiParam({ name: 'xuid', example: EXAMPLE_XUID })
  async getOmahaRecentPlayers(
    @Param('xuid') xuid: string,
  ) {
    const blfFile = this.haloReachUserService.getRecentPlayersFile(xuid);

    return new StreamableFile(blfFile, { disposition: "filename=recent_players.bin" });
  }

  @ApiOperation({
    summary: 'Halo 3 / ODST User File',
    description: "Used to retrieve a Halo 3 or Halo 3: ODST user.bin BLF file. Typically required for gameplay.",
  })
  @ApiTags('Halo 3')
  @ApiTags('Halo 3: ODST')
  @Get('/:unk1/:unk2/:unk3/:xuid/user.bin')
  @ApiParam({ name: 'xuid', example: EXAMPLE_XUID })
  async getHalo3User(
    @Param('xuid', ParseXUIDPipe) xuid: BigInt,
  ) {
    const blfFile = await this.halo3UserService.getUserFile(xuid);

    return new StreamableFile(blfFile, { disposition: "filename=user.bin" });
  }

  @ApiOperation({
    summary: 'Halo 3 / ODST User File',
    description: "Used to retrieve a Halo 3 user.bin BLF file in 08172 and older builds. Typically required for gameplay.",
  })
  @ApiTags('Halo 3')
  @Get('/:unk1/:unk2/:xuid/user.bin')
  @ApiParam({ name: 'xuid', example: EXAMPLE_XUID })
  async getHalo3PreReleaseUser(
    @Param('xuid', ParseXUIDPipe) xuid: BigInt,
  ) {
    const blfFile = await this.halo3UserService.getUserFile(xuid);

    return new StreamableFile(blfFile, { disposition: "filename=user.bin" });
  }

  @ApiOperation({
    summary: 'Halo 3 Recent Players',
    description: "Used to retrieve a Halo 3 recent_players.bin BLF file. Typically required for gameplay. We're not really sure what this data does yet.",
  })
  @ApiTags('Halo 3')
  @Get('/:unk1/:unk2/:unk3/:xuid/recent_players.bin')
  @ApiParam({ name: 'xuid', type: 'string', example: EXAMPLE_XUID })
  async getHalo3RecentPlayers(
    @Param('xuid', ParseXUIDPipe) xuid: BigInt,
  ) {
    const blfFile = await this.halo3UserService.getRecentPlayersFile(xuid);

    return new StreamableFile(blfFile, { disposition: "filename=recent_players.bin" });
  }
}
