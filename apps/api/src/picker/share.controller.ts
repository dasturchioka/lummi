import {
  Controller,
  Get,
  HttpCode,
  HttpException,
  Inject,
  NotFoundException,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { SessionCustomerId, SessionGuard } from '../auth/session.guard';
import { readBody } from '../receipts/read-body';
import { MAX_CARD_BYTES, PickerShareService } from './share.service';

@Controller()
export class PickerShareController {
  constructor(@Inject(PickerShareService) private readonly share: PickerShareService) {}

  /** Raw JPEG bytes, outside the ts-rest contract (it has no raw bodies), like receipts. */
  @Post('me/picker/card')
  @UseGuards(SessionGuard)
  @HttpCode(200)
  async prepare(@SessionCustomerId() customerId: number, @Req() req: Request) {
    const parsed: unknown = req.body;
    const bytes = Buffer.isBuffer(parsed) ? parsed : await readBody(req, MAX_CARD_BYTES);
    if (!bytes || bytes.length > MAX_CARD_BYTES)
      throw new HttpException({ code: 'too_large' }, 413);
    const r = await this.share.prepare(customerId, bytes);
    if (r === 'disabled') throw new HttpException({ code: 'disabled' }, 403);
    if (r === 'busy') throw new HttpException({ code: 'busy' }, 429);
    if (r === 'unreadable') throw new HttpException({ code: 'unreadable' }, 422);
    return r;
  }

  /** No session: Telegram fetches it, and the name cannot be guessed. */
  @Get('share-cards/:file')
  async card(@Param('file') file: string, @Res() res: Response): Promise<void> {
    const match = /^([0-9a-f]{40})\.jpg$/.exec(file);
    const bytes = match ? await this.share.publicCard(match[1]!) : null;
    if (!bytes) throw new NotFoundException();
    res
      .status(200)
      .set({ 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=300' })
      .send(Buffer.from(bytes));
  }
}
