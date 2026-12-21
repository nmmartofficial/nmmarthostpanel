# Studio 5 · Image shapes

App Config → App Studio → Image shapes. Choose one shape per group for the whole store. Reset shapes restores Circle for brands and Rounded for both category levels. Save Studio commits all edits together.

After studio_display_settings, apply studio_image_shapes (qa/studio-shapes.sql) once. Both are installed on AppHost. The v1 read response adds brand_shape, category_shape and subcategory_shape. Render square image boxes with corner radii of 50% for Circle, 24% for Rounded and 0 for Square. The preview uses sample icons. Android integration is deferred.

save_studio_appearance takes the previous save arguments plus p_brand_shape, p_category_shape and p_subcategory_shape. Existing saves retain shapes. A failed shape constraint rolls back the entire save including revision.
