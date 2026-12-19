import { Body, Controller, Get, Post, Request, Res, UseGuards } from '@nestjs/common';
import { AuthService } from './auth.service';
import { Response } from 'express';
import { AuthGuard } from './auth.guard';
import { ReferralCodeService } from 'src/referral/referral.service';

@Controller('auth')
export class AuthController {

    constructor(private readonly auth: AuthService,
        private readonly referralCodeService: ReferralCodeService
    ) { }

    @Post('login')
    async login(
        @Body() body: { provider?: string; provider_access_data?: unknown; referralCode?: string },
        @Res({ passthrough: true }) response: Response,
    ): Promise<{ token: string, hasAccess: boolean, userName: string }> {
        const result = await this.auth.authenticateWithProvider(
            body?.provider,
            body?.provider_access_data,
            body?.referralCode,
        );
        response.cookie('access_token', result.token, {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            sameSite: 'strict',
            maxAge: 3600000,
        });
        return result;
    }

    @Post('/twitter')
    signInWithTwitter(@Body() userEmail?) {
        return this.auth.signInWithTwitter(userEmail);
    }

    @Post('/twitter/accessToken')
    fetchTwitterUserAccessToken(@Body() { oauth_token, oauth_verifier }: { oauth_token: string, oauth_verifier: string }) {
        return this.auth.fetchTwitterUserAccessToken(oauth_token, oauth_verifier);
    }

    @Post('/twitter/verify')
    verifyTwitterUser(@Body() { oauth_token, oauth_token_secret, user_id, screen_name }: { oauth_token: string, oauth_token_secret: string, user_id: string, screen_name: string }) {
        return this.auth.verifyTwitterUser(oauth_token, oauth_token_secret, user_id, screen_name);
    }

    @Get('/google')
    signInWithGoogle() {
        return this.auth.signInWithGoogle();
    }

    @UseGuards(AuthGuard)
    @Post('/wallet/challenge')
    async walletChallenge(
        @Request() req,
        @Body('walletAddress') walletAddress: string,
    ) {
        return this.auth.createWalletChallenge(req.user.emailId, walletAddress);
    }

    @UseGuards(AuthGuard)
    @Post('/wallet')
    async signInWithWallet(
        @Request() req,
        @Body('walletAddress') walletAddress: string,
        @Body('signature') signature: string,
        @Body('challengeToken') challengeToken: string,
    ) {
        return this.auth.signInWithWallet(req.user.emailId, walletAddress, signature, challengeToken);
    }

    @UseGuards(AuthGuard)
    @Post('myrefcode')
    async getMyReferralCode(@Request() req) {
        return this.referralCodeService.getMyReferralCode(req.user.emailId)
    }

    @UseGuards(AuthGuard)
    @Post('referral/generate')
    async generateReferralCode(@Request() req) {
        return this.referralCodeService.generateReferralCode(req.user.emailId)
    }

    @UseGuards(AuthGuard)
    @Get('score')
    async getReferralLeaderboard() {
        return this.referralCodeService.getReferralLeaderboard();
    }
}
