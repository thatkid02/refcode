import { TypeOrmModuleOptions } from '@nestjs/typeorm';

export const config: TypeOrmModuleOptions = {
  type: 'postgres',
  host: process.env.REFCODE_POSTGRES_DB_HOST || 'localhost',
  port: Number(process.env.REFCODE_POSTGRES_DB_PORT) || 5432,
  username: process.env.REFCODE_POSTGRES_DB_USER,
  password: process.env.REFCODE_POSTGRES_DB_PASSWORD,
  database: process.env.REFCODE_POSTGRES_DB_NAME,
  entities: [__dirname + '/**/*.entity{.ts,.js}'],
};
