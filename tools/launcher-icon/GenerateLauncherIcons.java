import java.awt.*;
import java.awt.geom.*;
import java.awt.image.BufferedImage;
import java.io.*;
import java.net.*;
import java.nio.file.*;
import javax.imageio.ImageIO;

// Generate a release-only Android resource overlay from the uploaded icon.
public class GenerateLauncherIcons {
    public static void main(String[] args) throws Exception {
        if (args.length != 2) throw new IllegalArgumentException("Usage: java GenerateLauncherIcons.java <file-or-url> <new-res-directory>");
        byte[] bytes;
        if (args[0].startsWith("https://")) {
            URI uri = URI.create(args[0]);
            if (!"mggkadgemqcyybsplkqc.supabase.co".equalsIgnoreCase(uri.getHost())
                || !uri.getPath().startsWith("/storage/v1/object/public/images/studio/"))
                throw new IllegalArgumentException("Use the Studio public image URL.");
            HttpURLConnection connection = (HttpURLConnection) uri.toURL().openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(15000);
            connection.setReadTimeout(20000);
            if (connection.getResponseCode() != 200) throw new IOException("Image download failed.");
            try (InputStream in = connection.getInputStream()) { bytes = in.readNBytes(5 * 1024 * 1024 + 1); }
            finally { connection.disconnect(); }
        } else {
            try (InputStream in = Files.newInputStream(Path.of(args[0]))) { bytes = in.readNBytes(5 * 1024 * 1024 + 1); }
        }
        if (bytes.length > 5 * 1024 * 1024) throw new IOException("Image exceeds 5 MB.");
        BufferedImage image = ImageIO.read(new ByteArrayInputStream(bytes));
        if (image == null || image.getWidth() < 128 || image.getHeight() < 128
            || image.getWidth() > 4096 || image.getHeight() > 4096)
            throw new IOException("Use a PNG or JPEG between 128 and 4096 pixels per side.");
        Path root = Path.of(args[1]);
        if (Files.exists(root)) {
            try (var entries = Files.list(root)) {
                if (entries.findAny().isPresent()) throw new IOException("Output directory must be empty.");
            }
        }
        String[] densities = {"ldpi","mdpi","hdpi","xhdpi","xxhdpi","xxxhdpi"};
        int[] adaptive = {81,108,162,216,324,432}, legacy = {36,48,72,96,144,192};
        for (int i=0;i<densities.length;i++) {
            Path dir = root.resolve("mipmap-" + densities[i]);
            Files.createDirectories(dir);
            write(image, adaptive[i], true, false, dir.resolve("ic_launcher_foreground.png"));
            write(image, legacy[i], false, false, dir.resolve("ic_launcher.png"));
            write(image, legacy[i], false, true, dir.resolve("ic_launcher_round.png"));
        }
    }
    private static void write(BufferedImage source, int size, boolean adaptive, boolean round, Path output) throws IOException {
        BufferedImage out = new BufferedImage(size,size,BufferedImage.TYPE_INT_ARGB);
        Graphics2D g = out.createGraphics();
        g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
        g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BICUBIC);
        if (!adaptive) {
            if (round) g.setClip(new Ellipse2D.Double(0,0,size,size));
            g.setColor(Color.WHITE); g.fillRect(0,0,size,size);
        }
        // Keep the whole artwork inside the adaptive icon safe area.
        double max = size * (adaptive ? 0.60 : 0.88);
        double scale = Math.min(max/source.getWidth(), max/source.getHeight());
        int w = (int)Math.round(source.getWidth()*scale), h = (int)Math.round(source.getHeight()*scale);
        g.drawImage(source,(size-w)/2,(size-h)/2,w,h,null);
        g.dispose();
        ImageIO.write(out,"png",output.toFile());
    }
}
