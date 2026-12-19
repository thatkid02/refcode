import { Controller, Get, UseGuards, Request, Query } from '@nestjs/common';
import { ReferralCodeService } from './referral.service';
import { AuthGuard } from '../auth/auth.guard';

@Controller('refcode')
export class ReferralCodeController {
    constructor(private referralCodeService: ReferralCodeService) { }

    @Get()
    async verifyReferralCode(@Query('ref') referralCode: string) {
        const verification = await this.referralCodeService.referredUser(referralCode);
        return verification;
    }

    // @Get('gen')
    // async gen() {
    //     return this.referralCodeService.superGen("1");
    // }

    // @Get('verify')
    // async ver(@Query('ref') referralCode: string) {
    //     return this.referralCodeService.verifyRefCode(referralCode);
    // }

    @UseGuards(AuthGuard)
    @Get('generate')
    async generateReferralCode(@Request() req) {
        return this.referralCodeService.generateReferralCode(req.user.emailId);
    }

}
