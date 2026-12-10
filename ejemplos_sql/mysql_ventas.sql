-- Script MySQL de demostración con errores intencionales para la autocorrección
CREATE TABLE clientes (
    id INT AUTO_INCREMENT PRIMARY KEY,
    nombre VARCHAR(100) NOT NULL,
    ciudad VARCHAR(80)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE pedidos (
    id INT AUTO_INCREMENT PRIMARY KEY,
    cliente_id INT UNSIGNED
    total DECIMAL(10,2) NOT NULL, -- ERROR INTENCIONAL 1: falta coma antes de "total"
    estado VARCHAR(30) DEFAULT 'PENDIENTE',
    FOREIGN KEY (cliente_id) REFFERENCES clientes(id) -- ERROR INTENCIONAL 2: "REFFERENCES" mal escrito
);

CREATE TABLE detalle_pedidos (
    id INT AUTO_INCREMENT PRIMARY KEY,
    pedido_id INT,
    producto VARCHAR(120) NOT NULL,
    cantidad INT NOT NULL CHECK (cantidad > 0),
    precio_unidad TINYINTX DECIMAL(10,2) NOT NULL, -- ERROR INTENCIONAL 3: "TINYINTX" no existe
    FOREIGN KEY (pedido_id) REFERENCES pedidos(id)
);

DELIMITER //
CREATE PROCEDURE total_ventas_cliente(p_cliente INT)
BEGIN
    SELECT IFNULL(SUM(d.cantidad * d.precio_unidad), 0)
    FROM pedidos pe
    JOIN detalle_pedidos d ON d.pedido_id = pe.id
    WHERE pe.cliente_id = p_cliente;
END//
DELIMITER ;

SELECT c.nombre, COUNT(pe.id) AS pedidos
FROM clientes c
LEFT JOIN pedidos pe ON pe.cliente_id = c.id
GROUP BY c.id, c.nombre;
