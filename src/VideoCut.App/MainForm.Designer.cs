namespace VideoCut.App
{
    partial class MainForm
    {
        /// <summary>Variable del diseñador necesaria.</summary>
        private System.ComponentModel.IContainer components = null;

        /// <summary>Limpia los recursos que se estén usando.</summary>
        protected override void Dispose(bool disposing)
        {
            if (disposing && (components != null))
            {
                components.Dispose();
            }
            base.Dispose(disposing);
        }

        #region Código generado por el Diseñador de Windows Forms

        private void InitializeComponent()
        {
            System.ComponentModel.ComponentResourceManager resources = new System.ComponentModel.ComponentResourceManager(typeof(MainForm));
            menuPrincipal = new MenuStrip();
            menuArchivo = new ToolStripMenuItem();
            menuAbrir = new ToolStripMenuItem();
            menuExportar = new ToolStripMenuItem();
            separadorArchivo = new ToolStripSeparator();
            menuSalir = new ToolStripMenuItem();
            menuVer = new ToolStripMenuItem();
            menuTema = new ToolStripMenuItem();
            menuTemaSistema = new ToolStripMenuItem();
            menuTemaClaro = new ToolStripMenuItem();
            menuTemaOscuro = new ToolStripMenuItem();
            barraEstado = new StatusStrip();
            etiquetaEstado = new ToolStripStatusLabel();
            webView = new Microsoft.Web.WebView2.WinForms.WebView2();
            menuPrincipal.SuspendLayout();
            barraEstado.SuspendLayout();
            ((System.ComponentModel.ISupportInitialize)webView).BeginInit();
            SuspendLayout();
            //
            // menuPrincipal
            //
            menuPrincipal.Items.AddRange(new ToolStripItem[] { menuArchivo, menuVer });
            menuPrincipal.Location = new Point(0, 0);
            menuPrincipal.Name = "menuPrincipal";
            menuPrincipal.Size = new Size(1184, 24);
            menuPrincipal.TabIndex = 0;
            //
            // menuArchivo
            //
            menuArchivo.DropDownItems.AddRange(new ToolStripItem[] { menuAbrir, menuExportar, separadorArchivo, menuSalir });
            menuArchivo.Name = "menuArchivo";
            menuArchivo.Size = new Size(60, 20);
            menuArchivo.Text = "&Archivo";
            //
            // menuAbrir
            //
            menuAbrir.Name = "menuAbrir";
            menuAbrir.ShortcutKeys = Keys.Control | Keys.O;
            menuAbrir.Size = new Size(220, 22);
            menuAbrir.Text = "&Abrir video…";
            menuAbrir.Click += menuAbrir_Click;
            //
            // menuExportar
            //
            menuExportar.Enabled = false;
            menuExportar.Name = "menuExportar";
            menuExportar.ShortcutKeyDisplayString = "Ctrl+E";
            menuExportar.Size = new Size(220, 22);
            menuExportar.Text = "&Exportar tramo…";
            menuExportar.Click += menuExportar_Click;
            //
            // separadorArchivo
            //
            separadorArchivo.Name = "separadorArchivo";
            separadorArchivo.Size = new Size(217, 6);
            //
            // menuSalir
            //
            menuSalir.Name = "menuSalir";
            menuSalir.Size = new Size(220, 22);
            menuSalir.Text = "&Salir";
            menuSalir.Click += menuSalir_Click;
            //
            // menuVer
            //
            menuVer.DropDownItems.AddRange(new ToolStripItem[] { menuTema });
            menuVer.Name = "menuVer";
            menuVer.Size = new Size(36, 20);
            menuVer.Text = "&Ver";
            //
            // menuTema
            //
            menuTema.DropDownItems.AddRange(new ToolStripItem[] { menuTemaSistema, menuTemaClaro, menuTemaOscuro });
            menuTema.Name = "menuTema";
            menuTema.Size = new Size(180, 22);
            menuTema.Text = "&Tema";
            //
            // menuTemaSistema
            //
            menuTemaSistema.Name = "menuTemaSistema";
            menuTemaSistema.Size = new Size(180, 22);
            menuTemaSistema.Text = "Según &Windows";
            menuTemaSistema.Click += menuTemaSistema_Click;
            //
            // menuTemaClaro
            //
            menuTemaClaro.Name = "menuTemaClaro";
            menuTemaClaro.Size = new Size(180, 22);
            menuTemaClaro.Text = "&Claro";
            menuTemaClaro.Click += menuTemaClaro_Click;
            //
            // menuTemaOscuro
            //
            menuTemaOscuro.Name = "menuTemaOscuro";
            menuTemaOscuro.Size = new Size(180, 22);
            menuTemaOscuro.Text = "&Oscuro";
            menuTemaOscuro.Click += menuTemaOscuro_Click;
            //
            // barraEstado
            //
            barraEstado.Items.AddRange(new ToolStripItem[] { etiquetaEstado });
            barraEstado.Location = new Point(0, 739);
            barraEstado.Name = "barraEstado";
            barraEstado.Size = new Size(1184, 22);
            barraEstado.TabIndex = 2;
            //
            // etiquetaEstado
            //
            etiquetaEstado.Name = "etiquetaEstado";
            etiquetaEstado.Size = new Size(1169, 17);
            etiquetaEstado.Spring = true;
            etiquetaEstado.Text = "Listo";
            etiquetaEstado.TextAlign = ContentAlignment.MiddleLeft;
            //
            // webView
            //
            webView.AllowExternalDrop = true;
            webView.CreationProperties = null;
            webView.DefaultBackgroundColor = Color.Black;
            webView.Dock = DockStyle.Fill;
            webView.Location = new Point(0, 24);
            webView.Name = "webView";
            webView.Size = new Size(1184, 715);
            webView.TabIndex = 1;
            webView.ZoomFactor = 1D;
            //
            // MainForm
            //
            AutoScaleDimensions = new SizeF(7F, 15F);
            AutoScaleMode = AutoScaleMode.Font;
            ClientSize = new Size(1184, 761);
            Controls.Add(webView);
            Controls.Add(barraEstado);
            Controls.Add(menuPrincipal);
            Icon = (Icon)resources.GetObject("$this.Icon");
            MainMenuStrip = menuPrincipal;
            MinimumSize = new Size(800, 560);
            Name = "MainForm";
            StartPosition = FormStartPosition.CenterScreen;
            Text = "VideoCut";
            Load += MainForm_Load;
            FormClosing += MainForm_FormClosing;
            menuPrincipal.ResumeLayout(false);
            menuPrincipal.PerformLayout();
            barraEstado.ResumeLayout(false);
            barraEstado.PerformLayout();
            ((System.ComponentModel.ISupportInitialize)webView).EndInit();
            ResumeLayout(false);
            PerformLayout();
        }

        #endregion

        private MenuStrip menuPrincipal;
        private ToolStripMenuItem menuArchivo;
        private ToolStripMenuItem menuAbrir;
        private ToolStripMenuItem menuExportar;
        private ToolStripSeparator separadorArchivo;
        private ToolStripMenuItem menuSalir;
        private ToolStripMenuItem menuVer;
        private ToolStripMenuItem menuTema;
        private ToolStripMenuItem menuTemaSistema;
        private ToolStripMenuItem menuTemaClaro;
        private ToolStripMenuItem menuTemaOscuro;
        private StatusStrip barraEstado;
        private ToolStripStatusLabel etiquetaEstado;
        private Microsoft.Web.WebView2.WinForms.WebView2 webView;
    }
}
