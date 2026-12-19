import { Injectable, CanActivate, ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { AuthService } from './auth.service';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private authService: AuthService) { }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();

    const authHeader = request.headers['authorization'];
    if (!authHeader) {
      throw new UnauthorizedException('Authorization header is missing');
    }

    const token = this.extractTokenFromHeader(authHeader);


    if (!token) {
      throw new UnauthorizedException('Invalid token format');
    }

    try {
      const payload = await this.authService.verifyToken(token);
      if (
        !payload ||
        typeof payload.sub !== 'string' ||
        typeof payload.emailId !== 'string'
      ) {
        throw new UnauthorizedException('Invalid token claims');
      }
      request.user = payload;
      return true;
    } catch (error) {
      throw new UnauthorizedException('Invalid token', error.message);
    }
  }

  private extractTokenFromHeader(authHeader: string): string | null {
    const parts = authHeader.split(' ');
    if (parts.length === 2 && parts[0].toLowerCase() === 'bearer') {
      return parts[1];
    }
    return null;
  }
}
