import 'dotenv/config';
import app from './app';

const requiredEnvVars = ['DATABASE_URL', 'ADMIN_USERNAME', 'ADMIN_PASSWORD'] as const;
const missingEnvVars = requiredEnvVars.filter(key => !process.env[key]?.trim());
if (missingEnvVars.length > 0) {
    console.error(`Missing required environment variables: ${missingEnvVars.join(', ')}`);
    process.exit(1);
}

const port = Number(process.env.PORT) || 8080;
app.listen(port, () => {
    console.log('Magic happens on port ' + port);
});
