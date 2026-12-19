import { ForbiddenException, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { twitterConfig } from './auth.config';
import { makeSignature, obtainOauthAccessToken, obtainOauthRequestToken, requestTokenSignature } from './twitter/utils';
import { OAuth } from 'oauth';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { User } from 'src/db/entities/user.entity';
import { Repository } from 'typeorm';
import { uniqueNamesGenerator, Config, adjectives, colors, animals } from 'unique-names-generator';
import { AuthProvider } from 'src/db/entities/auth-provider.entity';
import { randomBytes } from 'crypto';
import { verifyMessage } from 'ethers';
import { getUserIdFromReferralCode, verifyExpiration } from '../referral/utils';

interface RequestTokenResponse {
    oauth_token: string;
    oauth_token_secret: string;
    oauth_callback_confirmed?: string;
}
@Injectable()
export class AuthService {

    constructor(
        @Inject(JwtService)
        private jwtService: JwtService,
        @InjectRepository(User)
        private userRepository: Repository<User>,
        @InjectRepository(AuthProvider)
        private authProviderRepository: Repository<AuthProvider>,
    ) { }

    async authenticateWithProvider(providerInput: string, providerAccessData: any, referralCode?: string): Promise<{ token: string, hasAccess: boolean, userName: string }> {
        const provider = String(providerInput || '').toLowerCase();
        let identity: { email: string, providerUserId: string, provider: string, metadata: Record<string, unknown> };

        if (provider === 'twitter') {
            identity = await this.verifyTwitterIdentity(providerAccessData);
        } else if (provider === 'google') {
            identity = await this.verifyGoogleIdentity(providerAccessData);
        } else {
            throw new UnauthorizedException('Unsupported sign-in provider');
        }

        return this.issueSessionForVerifiedIdentity(identity, referralCode);
    }

    private async verifyTwitterIdentity(data: any): Promise<{ email: string, providerUserId: string, provider: string, metadata: Record<string, unknown> }> {
        const oauthToken = data?.oauth_token;
        const oauthTokenSecret = data?.oauth_token_secret;
        if (typeof oauthToken !== 'string' || typeof oauthTokenSecret !== 'string' || !oauthToken || !oauthTokenSecret) {
            throw new UnauthorizedException('Twitter verification is required');
        }

        try {
            const verified = await this.verifyTwitterUser(oauthToken, oauthTokenSecret, '', '');
            if (!verified?.signin || !verified.emailId || !verified.screenName) {
                throw new Error('Incomplete Twitter profile');
            }
            return {
                email: String(verified.emailId).trim().toLowerCase(),
                providerUserId: String(verified.screenName),
                provider: 'twitter',
                metadata: { screenName: String(verified.screenName) },
            };
        } catch (error) {
            throw new UnauthorizedException('Twitter verification failed');
        }
    }

    private async verifyGoogleIdentity(data: any): Promise<{ email: string, providerUserId: string, provider: string, metadata: Record<string, unknown> }> {
        const accessToken = data?.access_token;
        if (typeof accessToken !== 'string' || !accessToken) {
            throw new UnauthorizedException('Google verification is required');
        }

        let profile: any;
        try {
            const response = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
                headers: { Authorization: `Bearer ${accessToken}` },
            });
            if (!response.ok) {
                throw new Error('Google rejected the access token');
            }
            profile = await response.json();
        } catch (error) {
            throw new UnauthorizedException('Google verification failed');
        }

        if (typeof profile?.sub !== 'string' || typeof profile?.email !== 'string' || profile.email_verified !== true) {
            throw new UnauthorizedException('Verified Google email is required');
        }

        return {
            email: profile.email.trim().toLowerCase(),
            providerUserId: profile.sub,
            provider: 'google',
            metadata: { email: profile.email },
        };
    }

    private async issueSessionForVerifiedIdentity(identity: { email: string, providerUserId: string, provider: string, metadata: Record<string, unknown> }, referralCode?: string): Promise<{ token: string, hasAccess: boolean, userName: string }> {
        let user = await this.userRepository.findOne({ where: { email: identity.email } });

        if (!user) {
            const randomName: string = uniqueNamesGenerator({
                dictionaries: [adjectives, colors, animals]
            });
            user = this.userRepository.create({
                email: identity.email,
                username: randomName,
            });
            await this.userRepository.save(user);
            if (referralCode) {
                await this.applyReferralCode(user, referralCode);
            }
        }

        const providers = await this.authProviderRepository.find({ where: { user_id: user.id } });
        const alreadyLinked = providers.some((auth) =>
            auth.provider === identity.provider && auth.provider_user_id === identity.providerUserId
        );

        if (!alreadyLinked) {
            const linkedToAnotherUser = await this.authProviderRepository.findOne({
                where: { provider: identity.provider, provider_user_id: identity.providerUserId }
            });
            if (linkedToAnotherUser && linkedToAnotherUser.user_id !== user.id) {
                throw new ForbiddenException('This provider account is linked to another user');
            }
            const newAuthProvider = this.authProviderRepository.create({
                provider_user_id: identity.providerUserId,
                user_id: user.id,
                provider: identity.provider,
                provider_access_data: identity.metadata,
            });
            await this.authProviderRepository.save(newAuthProvider);
            providers.push(newAuthProvider);
        }

        const hasAccess = providers.some((auth) => auth.provider === 'metamask');
        const payload = {
            sub: String(user.id),
            emailId: user.email,
            username: user.username,
            auth: identity.provider,
        };
        const accessToken = this.generateAccessToken(payload);
        return { token: accessToken, hasAccess, userName: user.username };
    }

    private async applyReferralCode(newUser: User, referralCode: string): Promise<void> {
        if (!referralCode || referralCode.length > 2048 || !verifyExpiration(referralCode)) {
            return;
        }
        const referrerIdValue = getUserIdFromReferralCode(referralCode);
        if (!referrerIdValue || !/^\d+$/.test(referrerIdValue)) {
            return;
        }
        const referrerId = Number(referrerIdValue);
        if (!Number.isSafeInteger(referrerId) || referrerId === newUser.id) {
            return;
        }
        const referrer = await this.userRepository.findOne({ where: { id: referrerId } });
        if (!referrer) {
            return;
        }
        newUser.referred_by = referrer.id;
        await this.userRepository.save(newUser);
        await this.userRepository.increment({ id: referrerId }, 'points', 1);
    }

    private normalizeWalletAddress(walletAddress: string): string {
        if (typeof walletAddress !== 'string' || !/^0x[a-fA-F0-9]{40}$/.test(walletAddress)) {
            throw new UnauthorizedException('Invalid wallet address');
        }
        return walletAddress.toLowerCase();
    }

    private walletMessage(email: string, walletAddress: string, challenge: string): string {
        return `ReF-Code wallet verification\nUser: ${email}\nWallet: ${walletAddress}\nChallenge: ${challenge}`;
    }

    async createWalletChallenge(email: string, walletAddress: string): Promise<{ message: string, challenge: string }> {
        const normalizedAddress = this.normalizeWalletAddress(walletAddress);
        const user = await this.userRepository.findOne({ where: { email: email } });
        if (!user) {
            throw new UnauthorizedException('User not found');
        }
        const challenge = this.jwtService.sign(
            {
                sub: String(user.id),
                purpose: 'wallet-link',
                walletNonce: randomBytes(16).toString('hex'),
            },
            { expiresIn: '5m' },
        );
        return {
            challenge,
            message: this.walletMessage(user.email, normalizedAddress, challenge),
        };
    }

    async signInWithWallet(
        email: string,
        walletAddress: string,
        signature: string,
        challengeToken: string,
    ) {
        const normalizedAddress = this.normalizeWalletAddress(walletAddress);
        if (typeof signature !== 'string' || typeof challengeToken !== 'string') {
            throw new UnauthorizedException('Wallet signature is required');
        }

        const user = await this.userRepository.findOne({ where: { email: email } });
        if (!user) {
            throw new UnauthorizedException('User not found');
        }

        let challengePayload: any;
        try {
            challengePayload = await this.jwtService.verifyAsync(challengeToken);
        } catch (error) {
            throw new UnauthorizedException('Invalid or expired wallet challenge');
        }
        if (
            challengePayload?.purpose !== 'wallet-link' ||
            challengePayload?.sub !== String(user.id) ||
            typeof challengePayload?.walletNonce !== 'string'
        ) {
            throw new UnauthorizedException('Invalid wallet challenge');
        }

        const message = this.walletMessage(user.email, normalizedAddress, challengeToken);
        let recoveredAddress: string;
        try {
            recoveredAddress = verifyMessage(message, signature);
        } catch (error) {
            throw new UnauthorizedException('Invalid wallet signature');
        }
        if (recoveredAddress.toLowerCase() !== normalizedAddress) {
            throw new UnauthorizedException('Wallet signature does not match address');
        }

        const existingForUser = await this.authProviderRepository.find({
            where: { user_id: user.id, provider: 'metamask' },
        });
        if (existingForUser.some((auth) => auth.provider_user_id?.toLowerCase() !== normalizedAddress)) {
            throw new ForbiddenException('A different wallet is already linked to this account');
        }
        if (existingForUser.length === 0) {
            const linkedToAnotherUser = await this.authProviderRepository.findOne({
                where: { provider: 'metamask', provider_user_id: normalizedAddress },
            });
            if (linkedToAnotherUser && linkedToAnotherUser.user_id !== user.id) {
                throw new ForbiddenException('This wallet is linked to another account');
            }
            const newAuthProvider = this.authProviderRepository.create({
                user_id: user.id,
                provider: 'metamask',
                provider_user_id: normalizedAddress,
                provider_access_data: { walletAddress: normalizedAddress }
            });
            await this.authProviderRepository.save(newAuthProvider);
        }

        return { hasAccess: true }
    }

    async verifyToken(token: string): Promise<any> {
        try {
            const payload = await this.jwtService.verifyAsync(token);
            return payload;
        } catch (error) {
            throw new Error(error);
        }
    }

    async signInWithTwitter(userEmail?: { email: string }) {
        const obtainRequestTokenConfig = {
            apiUrl: twitterConfig.request_token_uri,
            callbackUrl: twitterConfig.oauth_redirect_uri,
            consumerKey: twitterConfig['consumer_key'],
            consumerSecret: twitterConfig['consumer_secret'],
            method: "POST"
        };
        const requestTokenData = await obtainOauthRequestToken(
            obtainRequestTokenConfig
        );

        return requestTokenData

    }

    async fetchTwitterUserAccessToken(oauth_token: string, oauth_verifier: string): Promise<any> {
        const accessToken = await obtainOauthAccessToken({
            apiUrl: twitterConfig.access_token_uri,
            consumerKey: twitterConfig.consumer_key,
            consumerSecret: twitterConfig.consumer_secret,
            oauthToken: oauth_token,
            oauthVerifier: oauth_verifier,
            method: "POST"
        })
        return accessToken
    }

    async verifyTwitterUser(oauth_token, oauth_token_secret, user_id, screen_name): Promise<any> {
        const oauth = new OAuth(
            'https://api.twitter.com/oauth/request_token',
            'https://api.twitter.com/oauth/access_token',
            twitterConfig['consumer_key'],
            twitterConfig['consumer_secret'],
            '1.0',
            null,
            'HMAC-SHA1'
        );

        const token = oauth_token;
        const tokenSecret = oauth_token_secret;

        return new Promise((resolve, reject) => {
            oauth.get(
                'https://api.twitter.com/1.1/account/verify_credentials.json?include_email=true',
                token,
                tokenSecret,
                (err, data) => {
                    if (err) {
                        console.error('Error verifying credentials:', err);
                        reject(err);
                    } else {
                        const response = JSON.parse(data.toString());
                        resolve({ signin: true, screenName: response.screen_name, emailId: response.email, username: response.name, auth: 'twitter' });
                    }
                }
            );
        });


    }

    signInWithGoogle() {
        return true
    }


    generateRefreshToken(payload: any): string {
        return this.jwtService.sign(payload, {
            expiresIn: '7d',
        });
    }

    generateAccessToken(payload: any): string {
        return this.jwtService.sign(payload, {
            expiresIn: '1h',
        });
    }

    verifyRefreshToken(refreshToken: string): any {
        try {
            return this.jwtService.verify(refreshToken);
        } catch (error) {
            console.log(error)
            return null
        }
    }

}
