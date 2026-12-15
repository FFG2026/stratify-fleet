import { getContext } from '@/lib/data';
import { canReadHire } from '@/lib/hire';
import { checkedId } from '@/lib/ids';
import { rest } from '@/lib/rest';
import { downloadFile } from '@/lib/storage';

// Serves a hire condition photo to someone allowed to read the hire. The database decides who that is.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getContext();
  if (!ctx || ctx.demo || ctx.user.mustChangePassword || !canReadHire(ctx)) return new Response('Not found', { status: 404 });
  try {
    const { id } = await params;
    const rows = await rest<{ storage_path: string; content_type: string }[]>('/rest/v1/hire_photos?select=storage_path,content_type&id=eq.' + checkedId(id));
    const photo = rows[0];
    if (!photo || !/^image\/(jpeg|png|webp)$/.test(photo.content_type)) return new Response('Not found', { status: 404 });
    const file = await downloadFile(photo.storage_path, 'fleet-documents');
    if (!file?.body) return new Response('Not found', { status: 404 });
    return new Response(file.body, { headers: { 'content-type': photo.content_type, 'content-disposition': 'inline', 'cache-control': 'private, max-age=300', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; sandbox" } });
  } catch { return new Response('Not found', { status: 404 }); }
}
