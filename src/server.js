import app from './app.js';
import { migrate, query } from './db.js';
if (process.env.DATABASE_URL) await query('SELECT id FROM conferencia.units LIMIT 0');
else await migrate();
app.listen(process.env.PORT || 3000, () => console.log(`Conferência em http://localhost:${process.env.PORT || 3000}`));
